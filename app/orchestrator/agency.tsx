"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { officeClient, officeFetch, officeToken } from "../../lib/orchestrator/browser";
import type { Action } from "../../lib/orchestrator/contracts";
import { computeBudget, contextLimit, missionOrder, missions, plannedMissions, taskNames, type MissionId, type Run, type TaskId } from "../../lib/orchestrator/model";
import { desks, deskIds, type Desk, type WorldControls } from "./world-config";
import { StationPanel, type Services } from "./panels";
import Storefront from "./storefront";

const World = dynamic(() => import("./world"), { ssr: false, loading: () => <div className="agency-world world-loading">Opening the office…</div> });
const group: Record<TaskId, Desk> = {
  requirements: "research", embedding: "research", research: "research", layout: "build", build: "build",
  memory: "memory", qa: "qa", payments: "payments", inventory: "inventory",
};
type Saved = { id: string; missionId: MissionId; complete: boolean; score?: number };
type Reply = { run?: Run; error?: string; runs?: Saved[]; capabilities?: Services };
const emptyServices = { openai: false, stripe: false };

export default function Agency() {
  const [selected, setSelected] = useState<MissionId>("catalogue-chaos");
  const [run, setRun] = useState<Run | null>(null);
  const [runs, setRuns] = useState<Saved[]>([]);
  const [services, setServices] = useState<Services>(emptyServices);
  const [station, setStation] = useState<Desk | null>(null);
  const [near, setNear] = useState<Desk | null>(null);
  const [inspect, setInspect] = useState(false);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const [signal, setSignal] = useState("Standby");
  const [paymentReturn, setPaymentReturn] = useState("");
  const controls = useRef<WorldControls | null>(null);
  const current = useRef<Run | null>(null);
  const stationHeading = useRef<HTMLHeadingElement>(null);

  const adopt = useCallback((next: Run, replace = false) => {
    if (replace || (current.current?.id === next.id && next.revision >= current.current.revision)) {
      current.current = next;
      setRun(next);
    }
  }, []);

  const read = useCallback(async (id: string, replace = false) => {
    const response = await officeFetch("/api/orchestrator/" + id);
    const result = await response.json() as Reply;
    if (!response.ok || !result.run) throw new Error(result.error || "Could not open this shift.");
    if (result.capabilities) setServices(result.capabilities);
    adopt(result.run, replace);
  }, [adopt]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams(window.location.search);
      const returning = query.get("run");
      const result = query.get("result");
      if (returning) void read(returning, true).then(() => {
        if (result) setStation("payments");
      }).catch((problem: Error) => setError(problem.message));
      if (result === "waiting") setPaymentReturn("Waiting for Stripe’s signed confirmation. This page updates when the order is recorded.");
      if (result === "cancelled") setPaymentReturn("You returned from test checkout. Reopen the attempt or set it aside.");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [read]);

  const activeId = run?.id;
  useEffect(() => {
    if (!activeId) return;
    let active = true;
    const id = activeId;
    const client = officeClient();
    const live = client.channel("office-" + id).on("postgres_changes", {
      event: "UPDATE", schema: "public", table: "ap_runs", filter: "id=eq." + id,
    }, (event) => {
      if (!active) return;
      const row = event.new as Run;
      if (row.id && row.state) adopt(row);
    });
    void officeToken().then((token) => client.realtime.setAuth(token)).then(() => {
      if (!active) return;
      live.subscribe((status) => {
        if (!active) return;
        setSignal(status === "SUBSCRIBED" ? "Live Supabase" : "Supabase · polling");
        if (status === "SUBSCRIBED") void read(id).catch(() => {});
      });
    }).catch(() => { if (active) setSignal("Supabase · polling"); });
    const refresh = window.setInterval(() => { if (active && !document.hidden) void read(id).catch(() => {}); }, 7000);
    return () => { active = false; window.clearInterval(refresh); void client.removeChannel(live); };
  }, [activeId, adopt, read]);

  useEffect(() => {
    if (!station || !stationHeading.current) return;
    const title = stationHeading.current;
    title.focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 820px)").matches) title.scrollIntoView({ block: "nearest", behavior: "instant" });
    function close(event: KeyboardEvent) { if (event.key === "Escape") setStation(null); }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [station]);

  async function openShift(missionId: MissionId) {
    setJoining(true);
    setError("");
    try {
      const response = await officeFetch("/api/orchestrator", missionId);
      const result = await response.json() as Reply;
      if (!response.ok || !result.run) throw new Error(result.error || "Could not start the shift.");
      adopt(result.run, true);
      setPaymentReturn("");
      setStation(null);
      window.history.replaceState(null, "", window.location.pathname + "?run=" + result.run.id);
      void read(result.run.id).catch(() => {});
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not start the shift.");
    } finally { setJoining(false); }
  }

  async function loadSaved() {
    setJoining(true);
    setError("");
    try {
      const response = await officeFetch("/api/orchestrator");
      const result = await response.json() as Reply;
      if (!response.ok || !result.runs) throw new Error(result.error || "Could not load saved shifts.");
      setServices(result.capabilities ?? emptyServices);
      setRuns(result.runs);
      if (!result.runs.length) setError("No saved shifts yet. Choose a mission and begin.");
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Unable to load shifts."); }
    finally { setJoining(false); }
  }

  async function dispatch(action: Action, requestId?: string) {
    const active = current.current;
    if (!active) return false;
    setError("");
    try {
      const response = await officeFetch("/api/orchestrator/" + active.id, { id: requestId ?? crypto.randomUUID(), revision: active.revision, action });
      const result = await response.json() as Reply;
      if (result.run) adopt(result.run);
      if (!response.ok) throw new Error(result.error || "The task could not be saved.");
      return true;
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The task could not be saved.");
      return false;
    }
  }

  const state = run?.state;
  const info = missions[state?.missionId ?? selected];
  const taskIds = Object.keys(taskNames) as TaskId[];
  const tasks = state ? taskIds.map((id) => [id, state.tasks[id]] as const) : [];
  const taskStatus = (desk: Desk) => (
    tasks.find(([id, task]) => group[id] === desk && ["blocked", "stale"].includes(task.status)) ??
    tasks.find(([id, task]) => group[id] === desk && ["working", "needs_review", "queued"].includes(task.status)) ??
    tasks.find(([id, task]) => group[id] === desk && task.status === "done")
  )?.[1].status;
  const statuses = Object.fromEntries(deskIds.map((desk) => [desk, taskStatus(desk)]));
  const activeTasks = tasks.filter(([, task]) => task.status === "working" || task.status === "queued").length;
  const reviewTasks = tasks.filter(([, task]) => ["blocked", "needs_review", "stale"].includes(task.status)).length;

  function walk(desk: Desk) {
    controls.current?.walk(desk);
  }

  return <main className="agency-shell">
    <header className="agency-top">
      <div className="agency-wordmark"><span aria-hidden="true">▣</span> AGENT PANIC</div>
      <div className="agency-top-links">
        <Link href="/bakery">Original bakery demo</Link>
        {state && <button type="button" className="agency-pill" onClick={() => setInspect(!inspect)} aria-pressed={inspect}>{inspect ? "Simple view" : "Developer view"}</button>}
      </div>
    </header>

    {!state ? <section className="agency-hero" data-office-intro>
      <div className="agency-hero-copy">
        <p className="agency-kicker">AN ISOMETRIC AI MANAGEMENT GAME</p>
        <h1>The robots need<br />a <em>human.</em></h1>
        <p><strong>You’re the orchestrator.</strong> Walk the office, interview a business owner, and turn their broken brief into a working online shop. Assign the bots, decide what they know, and catch mistakes before they reach checkout.</p>
        <div className="mission-picker" aria-label="Choose a mission">
          {missionOrder.map((id) => <button type="button" key={id} aria-pressed={selected === id} onClick={() => setSelected(id)}>
            <b>{missions[id].title}</b><span>{missions[id].difficulty}</span>
          </button>)}
        </div>
        <div className="agency-actions"><button type="button" className="agency-button" disabled={joining}
          onClick={() => void openShift(selected)}>{joining ? "Connecting…" : "Begin shift"}</button>
          <button type="button" className="agency-button outline" disabled={joining} onClick={() => void loadSaved()}>Resume a shift</button></div>
        {runs.length > 0 && <div className="agency-actions">{runs.map((saved) => <button className="agency-pill" key={saved.id}
          onClick={() => void read(saved.id, true).catch((problem: Error) => setError(problem.message))}>
          {missions[saved.missionId].title} · {saved.complete ? "Report " + saved.score : "In progress"}</button>)}</div>}
        <small className="future-shifts">Planned shifts: {plannedMissions.join(" · ")}</small>
      </div>
      <Image className="agency-mascot" src="/panic-bot.webp" alt="A panicking yellow robot holding a work order" width={230} height={230} priority />
    </section> : <section className="shift-header">
      <div><p className="agency-kicker">{info.business.toUpperCase()} · {info.difficulty.toUpperCase()} SHIFT</p>
        <h1>{info.title}</h1><p>Master {info.owner} · Repair the brief and deliver an approved shop.</p></div>
      <div className="shift-controls">
        <button type="button" className="agency-pill" onClick={() => { current.current = null; setRun(null); setStation(null); window.history.replaceState(null, "", window.location.pathname); }}>Change mission</button>
        <button type="button" className="agency-pill" disabled={joining} onClick={() => void openShift(state.missionId)}>Restart shift</button>
      </div>
    </section>}

    {error && <p className="agency-warning agency-alert" role="alert">{error}</p>}
    {state && <div className="agency-hud" aria-label="Shift status">
      <span><b>{activeTasks}</b> active</span><span><b>{reviewTasks + (state.briefApproved ? 0 : 1)}</b> need attention</span>
      <span><b>{state.context?.units ?? 0}/{contextLimit}</b> simulated memory</span>
      <span><b>{state.spent}/{computeBudget}</b> simulated compute</span>
      <span><b>{state.storefront ? "R" + state.storefront.revision : "—"}</b> storefront</span>
      <span><b>{state.report ? "Delivered" : state.qa?.passed ? "Ready for review" : "Waiting for a shop"}</b> owner status</span>
    </div>}

    <div className="agency-layout">
      <div className="agency-floor-column">
        <section className="agency-frame">
          <div className="agency-frame-bar"><span><b aria-hidden="true">▪</b> OPERATIONS FLOOR</span><span>{state ? signal : "OFFICE PREVIEW"}</span></div>
          <World controls={controls} status={statuses} onNear={setNear} onOpen={(desk, technical) => { setStation(desk); if (technical) setInspect(true); }} />
          <div className="agency-floor-footer"><span><kbd>WASD</kbd> Walk <kbd>E</kbd> Interact <kbd>Q</kbd> Inspect</span>
            <span>{near ? "Nearby: " + desks[near].label : "Click a desk to walk there"}</span></div>
        </section>
        {state && <div className="agency-desk-nav" aria-label="Walk to a desk">{deskIds.map((id) =>
          <button key={id} type="button" className="agency-pill" onClick={() => walk(id)}>Walk to {desks[id].label}</button>)}</div>}
        {state?.storefront && run && <section className="agency-frame">
          <div className="agency-frame-bar"><span>STOREFRONT MONITOR</span><Link href={"/shop/" + run.id}>Open private shop ↗</Link></div>
          <Storefront shop={state.storefront.draft} revision={state.storefront.revision} approved={state.storefront.approved}
            checkout={state.checkout} practice={!state.storefront.metrics} />
        </section>}
      </div>

      <aside className="agency-sidebar">
        {state && station ? <section className="agency-frame" key={station}>
          <div className="agency-frame-bar"><span>WORKSTATION</span><button type="button" className="agency-pill" onClick={() => setStation(null)}>Close</button></div>
          <div className="agency-panel">
            <h2 ref={stationHeading} tabIndex={-1}>{station === "master" ? info.owner + " · The Master" : desks[station].label}</h2>
            {station === "payments" && paymentReturn && <p className="service-note" role="status">{paymentReturn}</p>}
            <StationPanel desk={station} state={state} dispatch={dispatch} services={services} />
          </div>
        </section> : <section className="agency-frame">
          <div className="agency-frame-bar"><span>SHIFT BOARD</span><span>{state ? activeTasks + " ACTIVE" : "YOUR ROLE"}</span></div>
          {state ? <ul className="agency-task-board">{tasks.map(([id, task]) => <li key={id}>
            <button type="button" onClick={() => walk(group[id])}><strong>{taskNames[id]}</strong>
              <span className={"agent-status " + task.status}>{task.status.replace("_", " ")}</span></button>
            {task.note && <small>{task.note}</small>}
          </li>)}</ul> : <div className="agency-panel agency-intro-board">
            <h2>Fix the brief. Lead the floor.</h2>
            <ol><li>Ask the Master what the shop actually needs.</li><li>Assign research and design, then choose what the bots remember.</li>
              <li>Inspect the draft, trace mistakes, and approve the test checkout.</li></ol>
          </div>}
        </section>}

        {state && station && <details className="agency-frame agency-details"><summary>All tasks · {activeTasks} active</summary>
          <ul className="agency-task-board">{tasks.map(([id, task]) => <li key={id}><button type="button" onClick={() => walk(group[id])}>
            <strong>{taskNames[id]}</strong><span className={"agent-status " + task.status}>{task.status.replace("_", " ")}</span></button></li>)}</ul>
        </details>}

        {state && <section className="agency-frame shift-log"><div className="agency-frame-bar"><span>INCIDENT TRAIL</span><span>{reviewTasks} TO REVIEW</span></div>
          <ul>{!state.briefApproved && <li><small>MASTER</small><span>The original brief needs your review.</span></li>}
            {state.events.slice(-6).reverse().map((event) => <li key={event.id}><small>{event.actor.toUpperCase()}</small><span>{event.label}</span>
              {event.parent && <small>↳ {state.events.find((earlier) => earlier.id === event.parent)?.label ?? "Earlier revision"}</small>}</li>)}</ul>
        </section>}

        {state && inspect && <section className="agency-frame">
          <div className="agency-frame-bar"><span>DEVELOPER INSPECTOR</span><span>R{run?.revision}</span></div>
          <div className="agency-panel">
            <p>{services.openai ? "OpenAI available" : "Workshop practice"} · Supabase database · {services.stripe ? "Stripe sandbox configured" : "Stripe setup pending"}</p>
            <p>Estimated context size {Math.ceil((state.context?.payload.length ?? 0) / 4)} tokens</p>
            {state.search?.metrics && <p>Embedding {state.search.metrics.model} · {state.search.metrics.dimensions} dimensions · {state.search.metrics.ms} ms</p>}
            {state.storefront?.metrics && <p>Generation {state.storefront.metrics.model} · {state.storefront.metrics.tokens ?? "—"} actual tokens · {state.storefront.metrics.ms} ms</p>}
            <details><summary>Exact approved context and provenance</summary><pre>{state.context?.payload || "Context is waiting for approval."}</pre></details>
            {state.checkout?.stripeId && <p>Stripe test session {state.checkout.stripeId}</p>}
          </div>
        </section>}
      </aside>
    </div>

    {state?.report && <section className="agency-frame agency-report">
      <div className="agency-frame-bar"><span>{state.checkout?.status === "paid" ? "SHIFT DEBRIEF" : "PRACTICE DEBRIEF"}</span><span>{state.report.total} / 100</span></div>
      <div className="agency-panel"><p>{state.report.reaction}</p>
        <ul>{state.report.categories.map((category) => <li key={category.label}>{category.label} · {category.score} / {category.total}</li>)}</ul>
        <details><summary>Decision history</summary><ol>{state.events.map((event) => <li key={event.id}>{event.label}</li>)}</ol></details>
      </div>
    </section>}
    <footer className="agency-footer"><span>Artificial intelligence. Human responsibility.</span><span>Fictional businesses · sandbox commerce</span></footer>
  </main>;
}
