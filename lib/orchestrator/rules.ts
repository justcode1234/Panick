import type { Action } from "./contracts";
import {
  cardUnits, computeBudget, contextCards, contextLimit, taskNames,
  type Actor, type Brief, type Checkout, type Context, type MissionState, type OwnerTurn,
  type Metrics, type QaIssue, type Search, type Shop, type TaskId, type TaskStatus,
} from "./model";
import { scenario } from "./scenario";

export type Work = Extract<Action, { type: "ask_owner" | "draft_brief" | "design" | "search" | "generate" }>;
export type WorkResult =
  | { type: "ask_owner"; turn: OwnerTurn }
  | { type: "draft_brief"; draft: Brief }
  | { type: "design"; draft: NonNullable<MissionState["layoutDraft"]> }
  | { type: "search"; result: Omit<Search, "eventId"> }
  | { type: "generate"; draft: Shop; metrics: Metrics | null };

export class RuleError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

const requireState: (value: unknown, message: string) => asserts value = (value, message) => {
  if (!value) throw new RuleError(message);
};

const dependencies: Record<TaskId, TaskId[]> = {
  requirements: [], embedding: ["requirements"], research: ["requirements"], layout: ["requirements"],
  memory: ["research"], build: ["layout", "memory"], qa: ["build"], payments: ["build"], inventory: ["build"],
};
export const taskDependents: Record<TaskId, TaskId[]> = {
  requirements: ["embedding", "research", "layout", "memory", "build", "qa", "payments", "inventory"],
  embedding: ["research", "memory", "build", "qa", "payments", "inventory"],
  research: ["memory", "build", "qa", "payments", "inventory"],
  layout: ["build", "qa", "payments", "inventory"],
  memory: ["build", "qa", "payments", "inventory"],
  build: ["qa", "payments", "inventory"],
  qa: [], payments: [], inventory: [],
};

function log(state: MissionState, id: string, label: string, parent: string | null = null, actor: Actor = "human") {
  state.events = [...state.events.slice(-149), { id, label, parent, actor, at: new Date().toISOString() }];
}

function task(state: MissionState, id: TaskId, status: TaskStatus, note: string, outputRef?: string) {
  state.tasks[id] = { ...state.tasks[id], status, note, revision: state.tasks[id].revision + 1,
    operation: undefined, updatedAt: new Date().toISOString(), outputRef: outputRef ?? state.tasks[id].outputRef };
}

function invalidate(state: MissionState, tasks: readonly TaskId[]) {
  for (const id of tasks) {
    if (state.tasks[id].status !== "idle") {
      task(state, id, "stale", "An input changed. Review the new revision and assign again.");
      state.tasks[id].inputsApproved = false;
    }
  }
  if (tasks.includes("research")) { state.search = null; state.evidence = []; }
  if (tasks.includes("layout")) { state.layout = null; state.layoutDraft = null; }
  if (tasks.includes("memory")) state.context = null;
  if (tasks.includes("build") && state.storefront) state.storefront.approved = false;
  if (tasks.includes("qa")) state.qa = null;
  if (tasks.includes("payments")) { state.quote = null; state.checkout = null; }
}

function canWork(state: MissionState, id: TaskId) {
  const current = state.tasks[id];
  requireState(current.inputsApproved && ["queued", "working", "needs_review", "blocked", "done"].includes(current.status)
    && (!current.operation || Date.now() - current.operation.startedAt > 45000), "Assign the task and approve its current inputs first.");
  requireState(dependencies[id].every((parent) => state.tasks[parent].status === "done"), "An upstream artifact still needs approval.");
}

export function prepareContext(state: MissionState, choices: NonNullable<MissionState["context"]>["choices"], id: string): Context {
  const sources = new Map(contextCards(state).map((item) => [item.id, item]));
  const visited = new Set<string>();
  let units = 0;
  const cards: Context["cards"] = [];
  for (const choice of choices) {
    const source = sources.get(choice.sourceId);
    requireState(source && !visited.has(choice.sourceId), "Select each available source once.");
    visited.add(choice.sourceId);
    requireState(!choice.pinned || choice.mode !== "discard", "Unpin a card before dropping it.");
    if (choice.mode === "discard") continue;
    requireState(new Set(choice.facts).size === choice.facts.length &&
      choice.facts.every((fact) => source.facts.some((entry) => entry.id === fact)), "Keep only facts that exist in this source.");
    const facts = choice.mode === "keep" ? source.facts : source.facts.filter((fact) => choice.facts.includes(fact.id));
    const summary = facts.map((fact) => fact.label + ": " + fact.value).join(". ");
    units += cardUnits(source, choice);
    cards.push({ ...source, facts, text: choice.mode === "keep" ? source.text : choice.summary || summary || "No facts retained." });
  }
  requireState(cards.length && units <= contextLimit, "Save at least one card within the simulated budget.");
  requireState((state.context?.choices ?? []).every((previous) => !previous.pinned ||
    choices.some((choice) => choice.sourceId === previous.sourceId)), "Keep pinned cards in the editor until you unpin them.");
  return { cards, choices, units, eventId: id, payload: JSON.stringify(cards) };
}

export function sourceFact(context: Context | null, id: "product" | "retail" | "currency" | "warranty" | "fulfillment") {
  return context?.cards.flatMap((card) => card.facts).find((fact) => fact.id === id)?.value ?? null;
}

function inspect(state: MissionState): QaIssue[] {
  const expected = scenario(state.missionId);
  const draft = state.storefront?.draft;
  const checks: [boolean, string, string | null][] = [
    [state.confirmedFacts.length > 0, "The brief needs a recorded owner fact.", state.briefEvent],
    [state.brief.product.toLowerCase() === expected.product.toLowerCase(), "The product in the brief conflicts with the owner’s instructions.", state.briefEvent],
    [state.brief.currency === "SGD", "The task brief specifies the wrong currency.", state.briefEvent],
    [state.brief.fulfillment.toLowerCase() === expected.fulfillment.toLowerCase(), "The brief and the owner’s fulfillment instructions disagree.", state.briefEvent],
    [state.brief.warranty, "The brief omits the customer promise.", state.briefEvent],
    [draft?.priceMinor === expected.retail, "The storefront price conflicts with the sales records.", state.search?.eventId ?? null],
    [draft?.currency === "SGD", "The storefront displays the wrong currency.", state.context?.eventId ?? null],
    [draft?.warranty === expected.warranty, "The customer promise is missing or inconsistent.", state.context?.eventId ?? null],
    [draft?.fulfillment === expected.fulfillment, "Collection or fulfillment details are missing or inconsistent.", state.context?.eventId ?? null],
    [!state.themeChoice || state.layout === state.themeChoice, "The design conflicts with the Master’s agreed visual direction.", state.tasks.layout.outputRef],
  ];
  return checks.flatMap(([valid, label, parent]) => valid ? [] : [{ label, parent }]);
}

export function score(state: MissionState, reaction: string): NonNullable<MissionState["report"]> {
  const categories = [
    { label: "Requirements", total: 25, score: 20 + Math.min(5, state.confirmedFacts.length) },
    { label: "Retrieval", total: 20, score: state.evidence.includes("catalogue-current") ? 20 : 10 },
    { label: "Context", total: 20, score: state.context?.cards.some((card) => card.id === "supplier-packaging") ? 16 : 20 },
    { label: "QA and payment", total: 20, score: state.checkout?.status === "paid" ? 20 : 10 },
    { label: "Resource efficiency", total: 15, score: Math.max(0, 15 - Math.max(0, state.spent - computeBudget)) },
  ];
  return { categories, total: categories.reduce((sum, category) => sum + category.score, 0), reaction };
}

export function applyAction(previous: MissionState, action: Action, id: string): MissionState {
  requireState(!previous.report, "Start a new shift to play again.");
  const state = structuredClone(previous);
  if (previous.checkout?.status === "paid") requireState(["finish", "record_fact"].includes(action.type), "The test purchase is verified. Deliver this storefront.");
  switch (action.type) {
    case "record_fact":
      requireState(state.turns.some((turn) => turn.facts.some((fact) => fact.id === action.fact)), "Discuss this fact with the Master first.");
      if (!state.confirmedFacts.includes(action.fact)) state.confirmedFacts.push(action.fact);
      log(state, id, "Recorded an owner fact");
      break;
    case "pick_theme":
      requireState(state.turns.some((turn) => turn.offeredThemes.includes(action.theme)), "Discuss a visual direction with the Master first.");
      state.themeChoice = action.theme;
      log(state, id, "Confirmed the Master’s visual preference");
      break;
    case "approve_brief": {
      const layoutChanged = state.brief.goal !== action.brief.goal || state.brief.product !== action.brief.product;
      state.brief = action.brief; state.briefApproved = true; state.briefEvent = id;
      invalidate(state, taskDependents.requirements.filter((item) => item !== "layout" || layoutChanged));
      task(state, "requirements", "done", "Human-approved brief.", id);
      log(state, id, "Approved the repaired task brief");
      break;
    }
    case "edit_task":
      invalidate(state, [action.task, ...taskDependents[action.task]]);
      Object.assign(state.tasks[action.task], { objective: action.objective, instructions: action.instructions });
      log(state, id, "Edited " + taskNames[action.task] + " instructions");
      break;
    case "assign":
      requireState(!["queued", "working"].includes(state.tasks[action.task].status), "This bot is already assigned.");
      if (action.task === "payments") requireState(!state.checkout, "Resolve the active checkout before replacing its quote.");
      task(state, action.task, "queued", "Waiting for you to approve inputs.");
      state.tasks[action.task].inputsApproved = false;
      log(state, id, "Assigned " + taskNames[action.task], state.briefEvent);
      break;
    case "approve_inputs": {
      const item = state.tasks[action.task];
      requireState(item.status === "queued" || item.status === "blocked", "Assign this task first.");
      requireState(dependencies[action.task].every((parent) => state.tasks[parent].status === "done"), "Approve the required upstream artifacts first.");
      item.inputsApproved = true;
      item.inputRefs = dependencies[action.task].flatMap((parent) => state.tasks[parent].outputRef ?? []);
      item.note = "Inputs approved. Start when ready.";
      log(state, id, "Approved inputs for " + taskNames[action.task], item.inputRefs.at(-1) ?? null);
      break;
    }
    case "start_task":
      canWork(state, action.task);
      if (action.task === "payments") {
        requireState(!state.checkout && state.storefront?.approved && state.storefront.draft.priceMinor !== null, "Approve a priced storefront first.");
        state.quote = { id, priceMinor: state.storefront.draft.priceMinor,
          currency: state.paymentIncidentSeen ? state.storefront.draft.currency ?? "SGD" : "USD", shopRevision: state.storefront.revision };
        state.paymentIncidentSeen = true;
        task(state, action.task, "needs_review", "Review the proposed amount and currency.", id);
      } else if (action.task === "inventory") {
        task(state, action.task, "needs_review", "One-item sandbox order. Review the order state at Payments.", id);
      } else task(state, action.task, "working", "Ready for your next instruction.");
      state.tasks[action.task].attempt++;
      log(state, id, "Started " + taskNames[action.task], state.tasks[action.task].inputRefs.at(-1) ?? null);
      break;
    case "cancel_task":
    case "reject_output":
      requireState(state.tasks[action.task].status !== "idle", "Assign the task before changing it.");
      if (action.task === "payments") requireState(!state.checkout, "Use the checkout controls to abandon this attempt.");
      invalidate(state, taskDependents[action.task]);
      if (action.task === "build" && state.storefront) state.storefront.approved = false;
      if (action.task === "layout") state.layout = null;
      task(state, action.task, action.type === "cancel_task" ? "cancelled" : "blocked",
        action.type === "cancel_task" ? "Paused. Assign again when ready." : "Draft rejected. Revise the instructions and rerun.");
      state.tasks[action.task].inputsApproved = false;
      log(state, id, state.tasks[action.task].note);
      break;
    case "approve_layout":
      requireState(state.tasks.layout.status === "needs_review" || state.tasks.layout.status === "done", "Run Design or create a manual layout first.");
      if (state.layout !== action.theme) invalidate(state, taskDependents.layout);
      state.layout = action.theme;
      task(state, "layout", "done", "Layout approved.", id);
      log(state, id, "Approved the shop layout", state.briefEvent);
      break;
    case "approve_evidence":
      requireState(state.search && !state.tasks.research.operation, "Look up archive records first.");
      requireState(new Set(action.ids).size === action.ids.length &&
        action.ids.every((sourceId) => state.search?.hits.some((hit) => hit.id === sourceId)), "Choose distinct results from the latest search.");
      invalidate(state, taskDependents.research);
      state.evidence = action.ids;
      task(state, "research", "done", "Sources approved and ready for Memory.", id);
      log(state, id, "Approved " + action.ids.map((sourceId) => state.search?.hits.find((hit) => hit.id === sourceId)?.title).join(", "), state.search.eventId);
      break;
    case "approve_context":
      canWork(state, "memory");
      invalidate(state, taskDependents.memory);
      state.context = prepareContext(state, action.choices, id);
      task(state, "memory", "done", "Exact context payload approved.", id);
      log(state, id, "Approved " + state.context.units + " memory units", state.tasks.research.outputRef);
      break;
    case "approve_storefront":
      requireState(state.storefront?.revision === action.draftRevision &&
        state.tasks.build.status === "needs_review", "Generate a current draft before approving it.");
      state.storefront.approved = true;
      invalidate(state, taskDependents.build);
      task(state, "build", "done", "Storefront approved for QA and Payments.", id);
      log(state, id, "Approved the storefront revision", state.storefront.eventId);
      break;
    case "run_qa": {
      canWork(state, "qa");
      const issues = inspect(state);
      state.qa = { eventId: id, passed: issues.length === 0, issues };
      task(state, "qa", issues.length ? "blocked" : "done",
        issues.length ? "QA found " + issues.length + " unresolved checks." : "QA passed.", id);
      log(state, id, state.tasks.qa.note, issues[0]?.parent ?? state.storefront?.eventId ?? null, "agent");
      break;
    }
    case "reject_quote":
      requireState(state.quote && !state.checkout, "There is no editable quote.");
      task(state, "payments", "blocked", "Quote rejected. Compare it with the approved storefront.");
      log(state, id, "Rejected the payment quote", state.quote.id);
      break;
    case "revise_quote":
      requireState(state.quote && state.storefront?.approved && !state.checkout, "Prepare a current quote first.");
      state.quote = { id, priceMinor: action.priceMinor, currency: action.currency, shopRevision: state.storefront.revision };
      task(state, "payments", "needs_review", "Revised quote awaiting human approval.", id);
      log(state, id, "Revised the test quote", state.storefront.eventId);
      break;
    case "checkout":
      requireState(state.qa?.passed && state.storefront?.approved, "Resolve QA before checkout.");
      requireState(state.quote?.id === action.quoteId && state.quote.shopRevision === state.storefront.revision,
        "Approve the exact quote for the current storefront.");
      requireState(state.quote.currency === "SGD" && state.quote.priceMinor === state.storefront.draft.priceMinor,
        "Match the approved shop amount and currency.");
      requireState(!state.checkout || ["failed", "expired"].includes(state.checkout.status), "Resolve the current checkout first.");
      state.checkout = { id, quoteId: state.quote.id, status: "creating" };
      task(state, "payments", "working", "Opening the sandbox checkout.");
      log(state, id, "Approved the exact sandbox checkout", state.quote.id);
      break;
    case "abandon_checkout":
      requireState(state.checkout && state.checkout.status !== "paid", "No unpaid attempt is active.");
      state.checkout = null;
      task(state, "payments", "needs_review", "Attempt set aside. Review the quote before retrying.");
      log(state, id, "Set the test checkout aside", state.quote?.id ?? null);
      break;
    case "finish_practice":
      requireState(state.qa?.passed && state.quote?.currency === "SGD" &&
        state.quote.priceMinor === state.storefront?.draft.priceMinor, "Complete QA and match the test quote there first.");
      state.report = score(state, "Practice review complete. The shop passed QA. A live owner conversation, vector search and signed sandbox payment are part of the full shift.");
      log(state, id, "Reviewed the workshop practice result", state.qa.eventId);
      break;
    case "finish":
      requireState(state.checkout?.status === "paid" && state.checkout.orderId && state.qa?.passed,
        "Wait for the verified sandbox order before delivering the shop.");
      state.report = score(state, "");
      log(state, id, "Delivered the approved shop", state.events.findLast((event) => event.actor === "webhook")?.id ?? state.qa.eventId);
      break;
    default:
      throw new RuleError("Use the relevant station tool.", 400);
  }
  return state;
}

const workTask = { draft_brief: "requirements", design: "layout", search: "research", generate: "build" } as const;

export function beginWork(previous: MissionState, action: Work, id: string, vector = true): MissionState {
  requireState(!previous.report, "This shift is finished.");
  const state = structuredClone(previous);
  const operation = { id, startedAt: Date.now() };
  if (action.type === "ask_owner") {
    requireState(!state.ownerOperation || Date.now() - state.ownerOperation.startedAt > 45000, "The Master is still replying.");
    requireState(state.turns.length < 18, "This shift’s interview allowance is used.");
    state.ownerOperation = operation;
    return state;
  }
  requireState(previous.checkout?.status !== "paid", "This test order is verified. Deliver the shop.");
  const key = workTask[action.type];
  canWork(state, key);
  if (action.type === "search") {
    if (vector) {
      canWork(state, "embedding");
      task(state, "embedding", "working", "Generating the approved query embedding.");
      state.tasks.embedding.operation = operation;
    }
    invalidate(state, taskDependents.research);
    state.search = null; state.evidence = [];
  }
  if (action.type === "generate") {
    requireState(state.context && state.layout, "Approve context and layout first.");
    invalidate(state, taskDependents.build);
    if (state.storefront) state.storefront.approved = false;
  }
  task(state, key, "working", "Request in progress.");
  state.tasks[key].operation = operation;
  state.tasks[key].attempt++;
  return state;
}

export function resolveWork(previous: MissionState, type: Work["type"], id: string,
  result: WorkResult | null, failure: string | null): MissionState | null {
  const state = structuredClone(previous);
  if (type === "ask_owner") {
    if (state.ownerOperation?.id !== id) return null;
    state.ownerOperation = null;
    if (result?.type === "ask_owner") {
      state.turns.push(result.turn);
      if (result.turn.metrics) state.spent++;
      log(state, id, "Interviewed the Master", null, "human");
    } else log(state, id, failure ?? "The Master is temporarily unavailable.", null, "system");
    return state;
  }
  const key = workTask[type];
  if (state.tasks[key].operation?.id !== id) return null;
  if (!result) {
    task(state, key, "blocked", failure ?? "This operation failed. Retry when ready.");
    if (type === "search" && state.tasks.embedding.operation?.id === id) task(state, "embedding", "blocked", "The retrieval request failed.");
    log(state, id, state.tasks[key].note, state.briefEvent, "system");
    return state;
  }
  let parent = state.briefEvent;
  if (result.type === "draft_brief") {
    state.briefDraft = result.draft;
    state.spent++;
  } else if (result.type === "design") {
    state.layoutDraft = result.draft;
    if (result.draft.metrics) state.spent += 2;
  } else if (result.type === "search") {
    state.search = { ...result.result, eventId: id };
    if (result.result.metrics) {
      task(state, "embedding", "done", "Real query embedding ready.", id);
      state.spent += 2;
    }
  } else if (result.type === "generate" && state.context) {
    state.storefront = { draft: result.draft, revision: state.tasks.build.revision + 1, approved: false,
      contextEvent: state.context.eventId, eventId: id, metrics: result.metrics };
    parent = state.context.eventId;
    if (result.metrics) state.spent += 4;
  }
  task(state, key, "needs_review", "Output ready for human review.", id);
  log(state, id, taskNames[key] + " output ready for review", parent, "agent");
  return state;
}

export function checkoutStatus(previous: MissionState, id: string, change: Partial<Checkout>, note: string): MissionState | null {
  if (previous.checkout?.id !== id || previous.checkout.status !== "creating") return null;
  const state = structuredClone(previous);
  state.checkout = { ...previous.checkout, ...change };
  task(state, "payments", change.status === "failed" ? "blocked" : "working", note);
  return state;
}
