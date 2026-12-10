import { NextResponse } from "next/server";
import { createGameClient, isConfigured, repairFields, type Repair } from "../../../lib/supabase";

export const runtime = "nodejs";

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!isConfigured || !secretKey) return failure("The game database is still being configured.", 503);

  const authorization = request.headers.get("authorization");
  const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token || token.length > 8192) return failure("Your guest session expired. Reconnect and try again.", 401);

  const length = request.headers.get("content-length");
  if (length && Number(length) > 1024) return failure("Repair request is too large.", 413);

  const input: unknown = await request.json().catch(() => null);
  if (
    !input || typeof input !== "object" || !("noticeId" in input) || !("attemptId" in input) ||
    typeof input.noticeId !== "string" || !/^[a-z-]{1,50}$/.test(input.noticeId) ||
    typeof input.attemptId !== "string" || !uuid.test(input.attemptId)
  ) return failure("Choose a notice and try again.", 400);

  try {
    const auth = createGameClient();
    const { data: { user }, error: authError } = await auth.auth.getUser(token);
    if (!user) {
      if (authError?.status && authError.status < 500) {
        return failure("Your guest session expired. Reconnect and try again.", 401);
      }
      return failure("Guest sign-in is temporarily unavailable. Try again.", 503);
    }

    const database = createGameClient(secretKey);
    const previous = await database.from("agent_panic_repairs").select(repairFields)
      .eq("id", input.attemptId).eq("player_id", user.id).maybeSingle<Repair>();
    if (previous.error) return failure("Could not check the previous repair. Try again.", 503);
    if (previous.data) {
      if (previous.data.notice_id !== input.noticeId) return failure("This repair ID was already used.", 409);
      return NextResponse.json({ repair: previous.data });
    }

    const { data: notice, error: noticeError } = await database.from("agent_panic_notices")
      .select("id,pickup_hours,is_current").eq("id", input.noticeId).maybeSingle();
    if (noticeError) return failure("Could not check the notice. Try again.", 503);
    if (!notice) return failure("This notice is no longer available.", 404);

    const { data: repair, error: writeError } = await database.from("agent_panic_repairs")
      .insert({
        id: input.attemptId,
        player_id: user.id,
        notice_id: notice.id,
        pickup_hours: notice.pickup_hours,
        verdict: notice.is_current ? "passed" : "failed",
      }).select(repairFields).single<Repair>();

    if (writeError?.code === "23505") {
      const duplicate = await database.from("agent_panic_repairs").select(repairFields)
        .eq("id", input.attemptId).eq("player_id", user.id).eq("notice_id", input.noticeId)
        .maybeSingle<Repair>();
      if (duplicate.error) return failure("Could not verify the saved repair. Try again.", 503);
      if (duplicate.data) return NextResponse.json({ repair: duplicate.data });
      return failure("This repair ID was already used.", 409);
    }
    if (writeError || !repair) return failure("Could not save your repair. Try again.", 503);
    return NextResponse.json({ repair }, { status: 201 });
  } catch {
    return failure("The game database is temporarily unavailable. Try again.", 503);
  }
}
