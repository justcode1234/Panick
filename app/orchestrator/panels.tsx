"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import type { Action } from "../../lib/orchestrator/contracts";
import { cardUnits, contextCards, contextLimit, missions, money, taskNames,
  type ContextChoice, type FactId, type MissionState, type TaskId, type Theme } from "../../lib/orchestrator/model";
import type { Desk } from "./world-config";

export type Dispatch = (action: Action, id?: string) => Promise<boolean>;
export type Services = { openai: boolean; stripe: boolean };
const text = (form: FormData, name: string) => String(form.get(name) ?? "");
const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); return new FormData(event.currentTarget); };
const ActionButton = ({ dispatch, action, children }: { dispatch: Dispatch; action: Action; children: ReactNode }) =>
  <button type="button" className="agency-button outline" onClick={() => void dispatch(action)}>{children}</button>;

function TaskControls({ state, id, dispatch }: { state: MissionState; id: TaskId; dispatch: Dispatch }) {
  const task = state.tasks[id];
  return <div className="task-control">
    <div className="agent-control-head"><strong>{taskNames[id]}</strong><span className={"agent-status " + task.status}>{task.status.replace("_", " ")}</span></div>
    {task.note && <p>{task.note}</p>}
    <div className="agency-actions">
      {["idle", "stale", "blocked", "cancelled", "done"].includes(task.status) &&
        <ActionButton dispatch={dispatch} action={{ type: "assign", task: id }}>Assign bot</ActionButton>}
      {task.status === "queued" && !task.inputsApproved &&
        <ActionButton dispatch={dispatch} action={{ type: "approve_inputs", task: id }}>Approve inputs</ActionButton>}
      {(task.status === "working" || task.status === "queued") &&
        <ActionButton dispatch={dispatch} action={{ type: "cancel_task", task: id }}>Pause task</ActionButton>}
      {task.status === "needs_review" &&
        <ActionButton dispatch={dispatch} action={{ type: "reject_output", task: id }}>Reject draft</ActionButton>}
    </div>
    <details className="task-instructions"><summary>Edit instructions</summary>
      <form className="agency-form" onSubmit={(event) => {
        const form = submit(event);
        void dispatch({ type: "edit_task", task: id, objective: text(form, "objective"), instructions: text(form, "instructions") });
      }}>
        <label>Objective<input name="objective" defaultValue={task.objective} maxLength={160} required /></label>
        <label>Instructions<textarea name="instructions" defaultValue={task.instructions} maxLength={400} rows={2} /></label>
        <button className="agency-button outline">Save changes</button>
      </form>
    </details>
  </div>;
}

function Owner({ state, dispatch, services }: { state: MissionState; dispatch: Dispatch; services: Services }) {
  const info = missions[state.missionId];
  return <>
    <p className="agency-quote">“{info.ticket}”</p>
    <p className="service-note">{services.openai ? "Live OpenAI conversation" : "Workshop practice · authored owner replies"}</p>
    <div className="owner-history" aria-live="polite">
      {state.turns.map((turn, index) => <div className="owner-turn" key={index}>
        <small>YOU · {turn.question}</small><p>{turn.reply}</p>
        <div className="agency-actions">
          {turn.facts.map((fact) => <button key={fact.id} type="button" className="agency-pill" disabled={state.confirmedFacts.includes(fact.id)}
            onClick={() => void dispatch({ type: "record_fact", fact: fact.id })}>
            {state.confirmedFacts.includes(fact.id) ? "Recorded" : "Record"} {fact.label.toLowerCase()}</button>)}
          {turn.offeredThemes.map((theme) => <button key={theme} type="button" className="agency-pill"
            onClick={() => void dispatch({ type: "pick_theme", theme })}>{state.themeChoice === theme ? "Agreed: " : "Propose "}{theme}</button>)}
        </div>
      </div>)}
    </div>
    <form className="agency-form" onSubmit={(event) => {
      const form = submit(event);
      const element = event.currentTarget;
      void dispatch({ type: "ask_owner", question: text(form, "question") }).then((ok) => { if (ok) element.reset(); });
    }}>
      <label>Ask the Master<input name="question" placeholder="What should we sell, and how do pickups work?" minLength={2} maxLength={380} required /></label>
      <button className="agency-button" disabled={Boolean(state.ownerOperation)}>{state.ownerOperation ? "Waiting for reply…" : "Ask a question"}</button>
    </form>
  </>;
}

function Requirements({ state, dispatch, services }: { state: MissionState; dispatch: Dispatch; services: Services }) {
  const brief = state.briefDraft ?? state.brief;
  return <>
    <TaskControls state={state} id="requirements" dispatch={dispatch} />
    {services.openai && state.tasks.requirements.inputsApproved &&
      <ActionButton dispatch={dispatch} action={{ type: "draft_brief" }}>Generate requirements draft</ActionButton>}
    <form className="agency-form" key={state.briefEvent ?? JSON.stringify(brief)} onSubmit={(event) => {
      const form = submit(event);
      void dispatch({ type: "approve_brief", brief: { goal: text(form, "goal"), product: text(form, "product"),
        currency: text(form, "currency") === "SGD" ? "SGD" : "USD", fulfillment: text(form, "fulfillment"), warranty: form.has("warranty") } });
    }}>
      <label>Goal<input name="goal" defaultValue={brief.goal} required maxLength={160} /></label>
      <div className="agency-form-row">
        <label>Product<input name="product" defaultValue={brief.product} required maxLength={160} /></label>
        <label>Currency<select name="currency" defaultValue={brief.currency}><option>USD</option><option>SGD</option></select></label>
      </div>
      <label>Fulfillment<input name="fulfillment" defaultValue={brief.fulfillment} placeholder="Ask the Master" required maxLength={160} /></label>
      <label className="agency-check"><input type="checkbox" name="warranty" defaultChecked={brief.warranty} /> Include the owner’s customer promise</label>
      <small>Facts you record are suggestions. Edit the brief before handing it off.</small>
      {state.confirmedFacts.length > 0 && <div className="confirmed-facts">{state.turns.flatMap((turn) => turn.facts)
        .filter((fact, index, rows) => state.confirmedFacts.includes(fact.id) && rows.findIndex((other) => other.id === fact.id) === index)
        .map((fact) => <span key={fact.id}><b>{fact.label}</b> {fact.id === "retail" ? money(Number(fact.value), "SGD") : fact.value}</span>)}</div>}
      <button className="agency-button">Approve brief</button>
    </form>
  </>;
}

function Research({ state, dispatch, services }: { state: MissionState; dispatch: Dispatch; services: Services }) {
  const search = state.search;
  return <>
    {services.openai && <TaskControls state={state} id="embedding" dispatch={dispatch} />}
    <TaskControls state={state} id="research" dispatch={dispatch} />
    {!services.openai && <p className="service-note">Browse real Supabase records by date and filters. Vector search is available when OpenAI is configured.</p>}
    {state.tasks.research.inputsApproved && (!services.openai || state.tasks.embedding.inputsApproved) &&
      <form className="agency-form" onSubmit={(event) => {
        const form = submit(event);
        const kind = text(form, "kind") as "all" | "catalogue" | "policy" | "supplier";
        void dispatch({ type: "search", query: text(form, "query"), filters: { kind, currentOnly: form.has("current"), limit: Number(form.get("limit")) } });
      }}>
        <label>Search phrase<input name="query" defaultValue={search?.query ?? "product retail price customer promise and pickup"} minLength={3} maxLength={160} required /></label>
        <div className="agency-form-row"><label>Source type<select name="kind"><option value="all">All sources</option><option value="catalogue">Catalogues</option><option value="policy">Owner policies</option><option value="supplier">Supplier records</option></select></label>
          <label>Result limit<select name="limit"><option>8</option><option>6</option><option>4</option><option>2</option></select></label></div>
        <label className="agency-check"><input type="checkbox" name="current" /> Filter to current documents</label>
        <button className="agency-button">{services.openai ? "Approve search and embed" : "Browse archive records"}</button>
      </form>}
    {search && <form className="agency-form" key={search.eventId} onSubmit={(event) => {
      const form = submit(event);
      void dispatch({ type: "approve_evidence", ids: form.getAll("source").map(String) });
    }}>
      <p className="service-note">{search.metrics ? "Ranked by actual vector similarity" : "Actual archive records sorted by date"}</p>
      {search.hits.map((hit) => <label className="agency-source" key={hit.id}>
        <input type="checkbox" name="source" value={hit.id} defaultChecked={state.evidence.includes(hit.id) || search.suggested === hit.id} />
        <span><b>{hit.title}</b><small>{hit.source} · {hit.issuedOn} · {hit.region} · v{hit.version}</small>
          <span>{hit.content}</span>{hit.similarity !== null && <small>Similarity {hit.similarity.toFixed(3)}</small>}</span>
      </label>)}
      <button className="agency-button" disabled={!search.hits.length}>Approve selected records</button>
    </form>}
  </>;
}

function Memory({ state, dispatch }: { state: MissionState; dispatch: Dispatch }) {
  const cards = contextCards(state);
  const [choices, setChoices] = useState<ContextChoice[]>(() => cards.map((card) =>
    state.context?.choices.find((choice) => choice.sourceId === card.id) ??
      { sourceId: card.id, mode: "keep", facts: card.facts.map((fact) => fact.id), pinned: false }));
  const available = choices.filter((choice) => cards.some((card) => card.id === choice.sourceId));
  const units = available.reduce((total, choice) => {
    const card = cards.find((record) => record.id === choice.sourceId);
    return total + (card ? cardUnits(card, choice) : 0);
  }, 0);
  const update = (sourceId: string, change: Partial<ContextChoice>) =>
    setChoices((items) => items.map((choice) => choice.sourceId === sourceId ? { ...choice, ...change } : choice));
  return <>
    <TaskControls state={state} id="memory" dispatch={dispatch} />
    <p className={units > contextLimit ? "agency-warning" : "service-note"}>Simulated memory {units} / {contextLimit} units</p>
    {available.map((choice) => {
      const card = cards.find((item) => item.id === choice.sourceId);
      if (!card) return null;
      const switchFact = (id: FactId) => update(card.id, { facts: choice.facts.includes(id) ? choice.facts.filter((fact) => fact !== id) : [...choice.facts, id] });
      return <div key={card.id} className="memory-card">
        <b>{card.label}</b><p>{card.text}</p>
        <div className="agency-form-row">
          <select aria-label={"Action for " + card.label} value={choice.mode} onChange={(event) => update(card.id, { mode: event.target.value as ContextChoice["mode"] })}>
            <option value="keep">Keep whole record</option><option value="compact">Compact selected facts</option><option value="discard" disabled={choice.pinned}>Discard</option>
          </select>
          <label className="agency-check"><input type="checkbox" checked={choice.pinned} disabled={choice.mode === "discard"}
            onChange={(event) => update(card.id, { pinned: event.target.checked })} /> Pin</label>
        </div>
        {choice.mode === "compact" && <>
          <div className="agency-actions">{card.facts.map((fact) => <label key={fact.id} className="agency-check"><input type="checkbox"
            checked={choice.facts.includes(fact.id)} onChange={() => switchFact(fact.id)} /> {fact.label}</label>)}</div>
          <label>Optional summary wording<textarea maxLength={220} value={choice.summary ?? ""} onChange={(event) => update(card.id, { summary: event.target.value })} /></label>
        </>}
      </div>;
    })}
    <details><summary>Inspect proposed input</summary>{available.filter((choice) => choice.mode !== "discard").map((choice) => {
      const card = cards.find((item) => item.id === choice.sourceId);
      return <p className="payload-line" key={choice.sourceId}>{card?.label}: {choice.mode === "keep" ? card?.text :
        choice.summary || card?.facts.filter((fact) => choice.facts.includes(fact.id)).map((fact) => fact.label + ": " + fact.value).join(". ") || "No details retained."}</p>;
    })}</details>
    {available.length > 0 && state.tasks.memory.inputsApproved &&
      <button className="agency-button" type="button" disabled={units > contextLimit} onClick={() => void dispatch({ type: "approve_context", choices: available })}>Approve compacted context</button>}
  </>;
}

function Builder({ state, dispatch }: { state: MissionState; dispatch: Dispatch }) {
  return <>
    <TaskControls state={state} id="layout" dispatch={dispatch} />
    {state.tasks.layout.inputsApproved && <ActionButton dispatch={dispatch} action={{ type: "design" }}>Start design</ActionButton>}
    {state.layoutDraft && <div className="memory-card">
      <b>{state.layoutDraft.theme} · {state.layoutDraft.audience}</b><p>{state.layoutDraft.rationale}</p>
      <div className="agency-actions">{(["studio", "midnight"] as Theme[]).map((theme) =>
        <ActionButton key={theme} dispatch={dispatch} action={{ type: "approve_layout", theme }}>Approve {theme}</ActionButton>)}</div>
    </div>}
    <TaskControls state={state} id="build" dispatch={dispatch} />
    {state.tasks.build.inputsApproved && <ActionButton dispatch={dispatch} action={{ type: "generate" }}>Generate shop draft</ActionButton>}
    {state.tasks.build.status === "needs_review" && state.storefront && <ActionButton dispatch={dispatch}
      action={{ type: "approve_storefront", draftRevision: state.storefront.revision }}>Approve this draft</ActionButton>}
  </>;
}

function Commerce({ state, dispatch, services }: { state: MissionState; dispatch: Dispatch; services: Services }) {
  const quote = state.quote;
  const checkout = state.checkout;
  return <>
    <TaskControls state={state} id="payments" dispatch={dispatch} />
    {state.tasks.payments.inputsApproved && !quote && <ActionButton dispatch={dispatch} action={{ type: "start_task", task: "payments" }}>Prepare a test quote</ActionButton>}
    {!services.stripe && <p className="service-note">Stripe sandbox credentials and a signed webhook are needed for a verified test purchase.</p>}
    {quote && <div className="memory-card">
      <strong>{money(quote.priceMinor, quote.currency)} · proposed test quote</strong>
      <p>Shop price {money(state.storefront?.draft.priceMinor ?? null, state.storefront?.draft.currency ?? null)}</p>
      {!checkout && <>
        <ActionButton dispatch={dispatch} action={{ type: "reject_quote" }}>Reject quote</ActionButton>
        <form className="agency-form" key={quote.id} onSubmit={(event) => {
          const form = submit(event);
          void dispatch({ type: "revise_quote", priceMinor: Math.round(Number(form.get("price")) * 100), currency: text(form, "currency") === "SGD" ? "SGD" : "USD" });
        }}>
          <div className="agency-form-row"><label>Amount<input type="number" name="price" step="0.01" min="0.50" max="200" defaultValue={quote.priceMinor / 100} required /></label>
            <label>Currency<select name="currency" defaultValue={quote.currency}><option>SGD</option><option>USD</option></select></label></div>
          <button className="agency-button outline">Save revised quote</button>
        </form>
      </>}
      {state.qa?.passed && services.stripe && (!checkout || ["failed", "expired"].includes(checkout.status)) &&
        <ActionButton dispatch={dispatch} action={{ type: "checkout", quoteId: quote.id }}>Approve exact test checkout</ActionButton>}
    </div>}
    {(!services.stripe || !services.openai) && state.qa?.passed && quote?.currency === "SGD" &&
      quote.priceMinor === state.storefront?.draft.priceMinor && <ActionButton dispatch={dispatch}
        action={{ type: "finish_practice" }}>View practice debrief</ActionButton>}
    {checkout && <div className="memory-card" aria-live="polite"><strong>Test checkout · {checkout.status}</strong>
      {checkout.status === "creating" && quote && <button type="button" className="agency-button outline"
        onClick={() => void dispatch({ type: "checkout", quoteId: quote.id }, checkout.id)}>Retry opening checkout</button>}
      {checkout.url && checkout.status === "open" && <a className="agency-button" href={checkout.url}>Open Stripe test checkout</a>}
      {checkout.orderId && <small>Verified order {checkout.orderId}</small>}
      {checkout.status !== "paid" && <ActionButton dispatch={dispatch} action={{ type: "abandon_checkout" }}>Set attempt aside</ActionButton>}
      {checkout.status === "paid" && <ActionButton dispatch={dispatch} action={{ type: "finish" }}>Deliver the shop to the Master</ActionButton>}
    </div>}
  </>;
}

export function StationPanel({ desk, state, dispatch, services }: { desk: Desk; state: MissionState; dispatch: Dispatch; services: Services }) {
  const [researchTab, setResearchTab] = useState<"brief" | "archive">("brief");
  switch (desk) {
    case "master": return <Owner state={state} dispatch={dispatch} services={services} />;
    case "research": return <>
      <div className="agency-actions"><button type="button" className="agency-pill" aria-pressed={researchTab === "brief"} onClick={() => setResearchTab("brief")}>Brief</button>
        <button type="button" className="agency-pill" aria-pressed={researchTab === "archive"} onClick={() => setResearchTab("archive")}>Search &amp; evidence</button></div>
      {researchTab === "brief" ? <Requirements state={state} dispatch={dispatch} services={services} /> : <Research state={state} dispatch={dispatch} services={services} />}
    </>;
    case "memory": return <Memory key={JSON.stringify(contextCards(state).map((card) => card.id))} state={state} dispatch={dispatch} />;
    case "build": return <Builder state={state} dispatch={dispatch} />;
    case "qa": return <><TaskControls state={state} id="qa" dispatch={dispatch} />
      {state.tasks.qa.inputsApproved && <ActionButton dispatch={dispatch} action={{ type: "run_qa" }}>Run verification</ActionButton>}
      {state.qa && <div className={"memory-card " + (state.qa.passed ? "" : "agency-warning")} role="status">
        <strong>{state.qa.passed ? "QA passed" : "QA found problems"}</strong>
        {state.qa.issues.map((issue) => <p key={issue.label}>{issue.label}{issue.parent && <small> ↳ {state.events.find((event) => event.id === issue.parent)?.label || "Earlier revision"}</small>}</p>)}
      </div>}</>;
    case "payments": return <Commerce state={state} dispatch={dispatch} services={services} />;
    case "inventory": return <><TaskControls state={state} id="inventory" dispatch={dispatch} />
      {state.tasks.inventory.inputsApproved && <ActionButton dispatch={dispatch} action={{ type: "start_task", task: "inventory" }}>Inspect sample stock</ActionButton>}
      <p>One item in this training order. {state.checkout?.status === "paid" ? "A verified test order is recorded." : "The sample order has not been paid."}</p></>;
  }
}
