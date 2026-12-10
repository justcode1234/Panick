export const missions = {
  "first-sale": { version: 1, title: "First Sale", business: "Crumb & Clover", owner: "Jo Lim", difficulty: "Easy",
    ticket: "Can you put my chocolate chip cookies online? They’re S$5 each. I haven’t explained collection yet." },
  "flower-power": { version: 1, title: "Flower Power", business: "Hana’s Stem Bar", owner: "Hana Lee", difficulty: "Normal",
    ticket: "Can you help me reach more customers? I have a bouquet in mind, but I’m open to ideas for the shop." },
  "catalogue-chaos": { version: 1, title: "Catalogue Chaos", business: "Signal & Sound", owner: "Mina Tan", difficulty: "Hard",
    ticket: "I need my headphones shop online before the rush. The catalogue is in the archive. Use the usual price and delivery details." },
} as const;
export type MissionId = keyof typeof missions;
export const missionOrder = ["first-sale", "flower-power", "catalogue-chaos"] as const;
export const plannedMissions = ["Restaurant handover", "Going Global", "Monday Meltdown"] as const;

export const taskNames = {
  requirements: "Requirements",
  embedding: "Embedding",
  research: "Research",
  layout: "Layout",
  memory: "Memory",
  build: "Build",
  qa: "QA",
  payments: "Payments",
  inventory: "Inventory",
} as const;

export type TaskId = keyof typeof taskNames;
export type TaskStatus = "idle" | "queued" | "working" | "needs_review" | "done" | "blocked" | "stale" | "cancelled";
export type Task = {
  status: TaskStatus; note: string; revision: number; objective: string; instructions: string;
  inputsApproved: boolean; inputRefs: string[]; outputRef: string | null; attempt: number; updatedAt: string | null;
  operation?: { id: string; startedAt: number };
};
export type FactId = "product" | "retail" | "currency" | "warranty" | "fulfillment";
export type Fact = { id: FactId; value: string; label: string };
export type Brief = { goal: string; product: string; currency: string; fulfillment: string; warranty: boolean };
export type Theme = "midnight" | "studio";
export type Shop = {
  title: string;
  headline: string;
  description: string;
  product: string;
  theme: Theme;
  priceMinor: number | null;
  currency: string | null;
  warranty: string | null;
  fulfillment: string | null;
};
export type Metrics = { model: string; ms: number; tokens: number | null; dimensions?: number };
export type SearchHit = {
  id: string;
  title: string;
  content: string;
  source: string;
  region: string;
  authority: string;
  issuedOn: string;
  version: string;
  kind: string;
  similarity: number | null;
  facts: Fact[];
};
export type Filters = { currentOnly: boolean; kind: "all" | "catalogue" | "policy" | "supplier"; limit: number };
export type Search = { query: string; filters: Filters; hits: SearchHit[]; suggested: string | null; metrics: Metrics | null; eventId: string };
export type ContextChoice = { sourceId: string; mode: "keep" | "compact" | "discard"; facts: FactId[]; pinned: boolean; summary?: string };
export type ContextCard = { id: string; label: string; text: string; facts: Fact[] };
export type Context = { cards: ContextCard[]; choices: ContextChoice[]; payload: string; units: number; eventId: string };
export type OwnerTurn = { question: string; reply: string; facts: Fact[]; offeredThemes: Theme[]; metrics: Metrics | null };
export type Quote = { id: string; priceMinor: number; currency: string; shopRevision: number };
export type Checkout = {
  id: string;
  quoteId: string;
  status: "creating" | "open" | "pending" | "paid" | "failed" | "expired";
  url?: string;
  stripeId?: string;
  orderId?: string;
};
export type Actor = "human" | "agent" | "system" | "webhook";
export type GameEvent = { id: string; at: string; actor: Actor; label: string; parent: string | null };
export type QaIssue = { label: string; parent: string | null };
export type Report = {
  categories: { label: string; score: number; total: number }[];
  total: number;
  reaction: string;
};
export type MissionState = {
  version: 1;
  missionId: MissionId;
  brief: Brief;
  briefDraft: Brief | null;
  confirmedFacts: FactId[];
  themeChoice: Theme | null;
  briefApproved: boolean;
  briefEvent: string | null;
  tasks: Record<TaskId, Task>;
  turns: OwnerTurn[];
  ownerOperation: { id: string; startedAt: number } | null;
  layout: Theme | null;
  layoutDraft: { theme: Theme; audience: string; rationale: string; metrics: Metrics | null } | null;
  search: Search | null;
  evidence: string[];
  context: Context | null;
  storefront: { draft: Shop; approved: boolean; revision: number; contextEvent: string; eventId: string; metrics: Metrics | null } | null;
  qa: { passed: boolean; issues: QaIssue[]; eventId: string } | null;
  quote: Quote | null;
  checkout: Checkout | null;
  paymentIncidentSeen: boolean;
  spent: number;
  events: GameEvent[];
  report: Report | null;
};
export type Run = { id: string; revision: number; state: MissionState };

export const contextLimit = 12;
export const computeBudget = 24;
export function money(minor: number | null, currency: string | null) {
  if (minor === null || !currency) return "Price unresolved";
  if (currency === "SGD") return "S$" + (minor / 100).toFixed(2);
  return currency + " " + (minor / 100).toFixed(2);
}

const task = (id: TaskId): Task => ({
  status: "idle", note: "", revision: 0, objective: taskNames[id], instructions: "",
  inputsApproved: false, inputRefs: [], outputRef: null, attempt: 0, updatedAt: null,
});

export function newMission(missionId: MissionId): MissionState {
  return {
    version: 1, missionId, brief: { goal: "Launch the catalogue online", product: "", currency: "USD", fulfillment: "Delivery", warranty: false },
    briefDraft: null, confirmedFacts: [], themeChoice: null, briefApproved: false, briefEvent: null,
    tasks: { requirements: task("requirements"), embedding: task("embedding"), research: task("research"), layout: task("layout"),
      memory: task("memory"), build: task("build"), qa: task("qa"), payments: task("payments"), inventory: task("inventory") },
    turns: [], ownerOperation: null, layout: null, layoutDraft: null, search: null, evidence: [], context: null, storefront: null,
    qa: null, quote: null, checkout: null, paymentIncidentSeen: false, spent: 0, report: null, events: [],
  };
}

export function contextCards(state: MissionState): ContextCard[] {
  const hits = new Map(state.search?.hits.map((hit) => [hit.id, hit]) ?? []);
  const evidence = state.evidence.flatMap((id) => {
    const hit = hits.get(id);
    return hit ? [{ id: hit.id, label: hit.title, text: hit.content, facts: hit.facts }] : [];
  });
  // Owner facts remain in the transcript when the player drops these working copies.
  const ownerFacts = new Map(state.turns.flatMap((turn) => turn.facts).filter((fact) => state.confirmedFacts.includes(fact.id)).map((fact) => [fact.id, fact]));
  // The retrieved pricing evidence is the catalogue authority for this task.
  for (const id of ["retail", "product"] as const) ownerFacts.delete(id);
  return [...evidence, ...Array.from(ownerFacts.values(), (fact) => ({
    id: "owner-" + fact.id, label: "Owner · " + fact.label, text: fact.value, facts: [fact],
  }))];
}

export function cardUnits(card: ContextCard, choice: ContextChoice) {
  if (choice.mode === "discard") return 0;
  if (choice.mode === "compact") return Math.max(1, choice.facts.length);
  return Math.max(2, Math.ceil(card.text.length / 58));
}
