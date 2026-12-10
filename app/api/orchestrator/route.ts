import { NextResponse } from "next/server";
import { missionId } from "../../../lib/orchestrator/contracts";
import { capabilities, fail, guest, payload, savedRuns, startRun } from "../../../lib/orchestrator/server";
import { RuleError } from "../../../lib/orchestrator/rules";

export async function GET(request: Request) {
  try { return NextResponse.json({ runs: await savedRuns(await guest(request)), capabilities: capabilities() }); }
  catch (error) { return fail(error); }
}

export async function POST(request: Request) {
  try {
    const player = await guest(request);
    const parsed = missionId.safeParse(await payload(request));
    if (!parsed.success) throw new RuleError("Choose an available mission.", 400);
    return NextResponse.json({ run: await startRun(player, parsed.data) }, { status: 201 });
  } catch (error) { return fail(error); }
}
