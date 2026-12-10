import { NextResponse } from "next/server";
import { handleEvent } from "../../../../lib/orchestrator/commerce";
import { fail } from "../../../../lib/orchestrator/server";
import { RuleError } from "../../../../lib/orchestrator/rules";

export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    const signature = request.headers.get("stripe-signature");
    if (!signature) throw new RuleError("Missing Stripe signature.", 400);
    if (Number(request.headers.get("content-length")) > 300000) throw new RuleError("Webhook payload too large.", 413);
    const status = await handleEvent(await request.text(), signature);
    return NextResponse.json({ status });
  } catch (error) { return fail(error); }
}
