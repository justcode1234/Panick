import { NextResponse } from "next/server";
import { actionRequest, requestId } from "../../../../lib/orchestrator/contracts";
import { openCheckout } from "../../../../lib/orchestrator/commerce";
import { ownerReaction, runWork } from "../../../../lib/orchestrator/providers";
import { capabilities, fail, guest, mergeResult, payload, readRun, repeated, saveStep } from "../../../../lib/orchestrator/server";
import { applyAction, beginWork, resolveWork, RuleError, type WorkResult } from "../../../../lib/orchestrator/rules";
import type { Run } from "../../../../lib/orchestrator/model";

export const maxDuration = 60;
type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Params) {
  try {
    const player = await guest(request);
    const id = requestId.safeParse((await context.params).id);
    if (!id.success) throw new RuleError("Invalid shift identifier.", 400);
    return NextResponse.json({ run: await readRun(player, id.data), capabilities: capabilities() });
  } catch (error) { return fail(error); }
}

export async function POST(request: Request, context: Params) {
  let latest: Run | undefined;
  try {
    const player = await guest(request);
    const id = requestId.safeParse((await context.params).id);
    const input = actionRequest.safeParse(await payload(request));
    if (!id.success || !input.success) throw new RuleError("Check the inputs for this action.", 400);
    const { revision, id: operationId, action } = input.data;
    const runId = id.data;
    latest = await readRun(player, runId);

    if (await repeated(latest, input.data)) {
      if (action.type === "checkout" && latest.state.checkout?.id === operationId) latest = await openCheckout(player, latest);
      return NextResponse.json({ run: latest });
    }
    if (revision !== latest.revision) throw new RuleError("The shift changed. Inspect the new revision and try again.");

    if (action.type === "ask_owner" || action.type === "draft_brief" || action.type === "design" || action.type === "search" || action.type === "generate") {
      const live = capabilities().openai;
      const running = beginWork(latest.state, action, operationId, live);
      const reservation = await saveStep(player, runId, revision, operationId, action, running);
      latest = await readRun(player, runId);
      if (!reservation.applied) return NextResponse.json({ run: latest });

      let result: WorkResult;
      try {
        result = await runWork(latest, player, action);
      } catch (error) {
        const problem = error instanceof RuleError ? error : new RuleError("The provider is unavailable. Retry this station.", 503);
        latest = await mergeResult(player, runId, "provider_error", (state) => resolveWork(state, action.type, operationId, null, problem.message));
        return fail(problem, latest);
      }
      latest = await mergeResult(player, runId, "provider_completed", (state) => resolveWork(state, action.type, operationId, result, null));
      return NextResponse.json({ run: latest });
    }

    if (action.type === "finish_practice" && capabilities().stripe && capabilities().openai) {
      throw new RuleError("Complete the test checkout to deliver this shift.");
    }
    if (action.type === "checkout" && !capabilities().stripe) throw new RuleError("Configure Stripe sandbox credentials and signing before opening checkout.", 503);
    const state = applyAction(latest.state, action, operationId);
    if (action.type === "finish" && state.report) {
      state.report.reaction = await ownerReaction({ ...latest, state });
    }
    const attempt = action.type === "checkout" && state.quote && state.checkout ? { id: state.checkout.id,
      quoteId: state.quote.id, priceMinor: state.quote.priceMinor, currency: state.quote.currency } : undefined;
    await saveStep(player, runId, revision, operationId, action, state, attempt);
    latest = await readRun(player, runId);
    if (action.type === "checkout") latest = await openCheckout(player, latest);
    return NextResponse.json({ run: latest });
  } catch (error) { return fail(error, latest); }
}
