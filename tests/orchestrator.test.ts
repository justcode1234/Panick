import assert from "node:assert/strict";
import { test } from "node:test";
import { actionSchema } from "../lib/orchestrator/contracts";
import { contextCards, missionOrder, newMission, type MissionState, type TaskId } from "../lib/orchestrator/model";
import { applyAction, beginWork, prepareContext, resolveWork, sourceFact } from "../lib/orchestrator/rules";
import { scenario } from "../lib/orchestrator/scenario";

const ids = (() => { let id = 0; return () => String(++id); })();

function brief(state: MissionState) {
  const s = scenario(state.missionId);
  return applyAction(state, { type: "approve_brief", brief: { goal: "Launch the shop", product: s.product,
    currency: "SGD", fulfillment: s.fulfillment, warranty: true } }, ids());
}

function queue(state: MissionState, task: TaskId) {
  return applyAction(applyAction(state, { type: "assign", task }, ids()), { type: "approve_inputs", task }, ids());
}

test("design and research begin independently, and cancellation ignores a late output", () => {
  let state = brief(newMission("catalogue-chaos"));
  state = queue(queue(state, "layout"), "research");
  const design = { type: "design" } as const;
  const query = { type: "search", query: "retail and pickup", filters: { kind: "all", currentOnly: false, limit: 6 } } as const;
  state = beginWork(beginWork(state, design, "design"), query, "search", false);
  assert.equal(state.tasks.layout.status, "working");
  assert.equal(state.tasks.research.status, "working");
  state = applyAction(state, { type: "cancel_task", task: "research" }, ids());
  assert.equal(resolveWork(state, "search", "search", null, "late"), null);
  assert.equal(state.tasks.layout.operation?.id, "design");
  const other = beginWork(beginWork(queue(queue(brief(newMission("catalogue-chaos")), "research"), "layout"),
    query, "search", false), design, "design");
  assert.equal(other.tasks.research.operation?.id, "search");
  assert.equal(other.tasks.layout.operation?.id, "design");
});

test("mission definitions are reused and context can retain an archived price or discard a policy", () => {
  for (const id of missionOrder) {
    const state = brief(newMission(id));
    const docs = scenario(id).documents;
    state.search = { eventId: "search", query: "retail", suggested: null, filters: { kind: "all", currentOnly: false, limit: 6 },
      hits: docs.map((doc) => ({ ...doc, similarity: null })), metrics: null };
    state.evidence = ["catalogue-archived", "owner-pickup"];
    const cards = contextCards(state);
    const result = prepareContext(state, cards.map((card) => ({ sourceId: card.id,
      mode: card.id === "owner-pickup" ? "discard" : "keep", pinned: false, facts: [] })), "memory");
    assert.equal(sourceFact(result, "retail"), String(scenario(id).previous));
    assert.equal(sourceFact(result, "fulfillment"), null);
    assert.ok(!result.payload.includes("owner-pickup"));
  }
});

test("dependent drafts go stale while independent layouts survive evidence changes", () => {
  let state = brief(newMission("catalogue-chaos"));
  state = queue(state, "research");
  const query = { type: "search", query: "price", filters: { kind: "all", currentOnly: false, limit: 6 } } as const;
  state = beginWork(state, query, "search-id", false);
  state = resolveWork(state, "search", "search-id", { type: "search", result: {
    query: query.query, filters: query.filters, hits: scenario("catalogue-chaos").documents.map((doc) => ({ ...doc, similarity: null })),
    suggested: null, metrics: null,
  } }, null)!;
  state.layout = "studio";
  state.tasks.layout.status = "done";
  state.tasks.build.status = "done";
  state = applyAction(state, { type: "approve_evidence", ids: ["catalogue-current"] }, ids());
  assert.equal(state.tasks.layout.status, "done");
  assert.equal(state.tasks.build.status, "stale");
});

test("checkout action parsing and QA gates reject invalid changes", () => {
  assert.equal(actionSchema.safeParse({ type: "revise_quote", priceMinor: -1, currency: "SGD" }).success, false);
  assert.throws(() => applyAction(newMission("first-sale"), { type: "checkout", quoteId: "test" }, ids()), /QA/);
  assert.throws(() => applyAction(newMission("first-sale"), { type: "finish" }, ids()), /verified/);
});
