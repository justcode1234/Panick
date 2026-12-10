"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { createGameClient, isConfigured, noticeFields, repairFields, type Notice, type Repair } from "../lib/supabase";

type Point = { x: number; y: number };
type Station = "records" | "terminal" | "qa";

const spotChecks = [
  { color: "red", guess: "purple", paint: "#fb6458" },
  { color: "blue", guess: "green", paint: "#62a0ff" },
] as const;

const stations = {
  records: { name: "Records", x: 1, y: 1 },
  terminal: { name: "Shop preview", x: 6, y: 1 },
  qa: { name: "Quality check", x: 6, y: 4 },
} satisfies Record<Station, Point & { name: string }>;

const stationIds = Object.keys(stations) as Station[];
const start = { x: 3, y: 3 };
const botStart = { x: 0, y: 0 };
const steps = [{ x: 0, y: 1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: -1, y: 0 }];
const blocked = [{ x: 3, y: 1 }, { x: 4, y: 1 }, { x: 1, y: 4 }];
const directions: Record<string, Point> = {
  arrowup: { x: 0, y: -1 }, w: { x: 0, y: -1 },
  arrowdown: { x: 0, y: 1 }, s: { x: 0, y: 1 },
  arrowleft: { x: -1, y: 0 }, a: { x: -1, y: 0 },
  arrowright: { x: 1, y: 0 }, d: { x: 1, y: 0 },
};

let browserClient: ReturnType<typeof createGameClient> | undefined;
let pendingGuest: ReturnType<typeof establishGuest> | undefined;

function getClient() {
  browserClient ??= createGameClient(undefined, true);
  return browserClient;
}

async function establishGuest() {
  const client = getClient();
  const { data: { session } } = await client.auth.getSession();
  if (session) return session;
  const guest = await client.auth.signInAnonymously();
  if (!guest.data.session) {
    throw new Error(guest.error?.code === "anonymous_provider_disabled"
      ? "Guest sign-in is disabled for this Supabase project."
      : "Could not sign in as a guest. Try reconnecting.");
  }
  return guest.data.session;
}

function getGuest() {
  pendingGuest ??= establishGuest().finally(() => { pendingGuest = undefined; });
  return pendingGuest;
}

function distance(a: Point, b: Point) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function isoPosition(point: Point, sortable = false) {
  return {
    left: ((point.x - point.y + 6) / 14 * 100) + "%",
    top: ((point.x + point.y + 1) / 14 * 100) + "%",
    zIndex: sortable ? 20 + Math.round((point.x + point.y) * 4) : undefined,
  };
}

function canStand(point: Point) {
  return point.x >= 0 && point.x < 8 && point.y >= 0 && point.y < 6 &&
    !blocked.some((fixture) => distance(point, fixture) === 0) &&
    !stationIds.some((id) => distance(point, stations[id]) === 0);
}

function nextBotStep(from: Point, player: Point) {
  if (distance(from, player) <= 1) return null;
  const queue: { point: Point; first: Point }[] = [];
  const seen = new Set([from.x + "," + from.y]);
  let point = from;
  let first: Point | undefined;
  while (true) {
    for (const step of steps) {
      const next = { x: point.x + step.x, y: point.y + step.y };
      const key = next.x + "," + next.y;
      if (!canStand(next) || distance(next, player) === 0 || seen.has(key)) continue;
      const firstMove = first || next;
      if (distance(next, player) === 1) return firstMove;
      seen.add(key);
      queue.push({ point: next, first: firstMove });
    }
    const queued = queue.shift();
    if (!queued) return null;
    point = queued.point;
    first = queued.first;
  }
}

function dateLabel(value: string) {
  return new Date(value + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric", month: "short", timeZone: "UTC",
  });
}

export default function Office() {
  const [player, setPlayer] = useState(start);
  const [bot, setBot] = useState(botStart);
  const [metBot, setMetBot] = useState(false);
  const [spotCheckIndex, setSpotCheckIndex] = useState(0);
  const [spotCheckFeedback, setSpotCheckFeedback] = useState<"correct" | "wrong" | null>(null);
  const spotCheck = spotChecks[spotCheckIndex];

  useEffect(() => {
    if (metBot) return;
    const next = nextBotStep(bot, player);
    const timer = window.setTimeout(() => {
      if (next) setBot(next);
      else setMetBot(true);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [bot, player, metBot]);
  const [station, setStation] = useState<Station | null>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [selected, setSelected] = useState<Notice | null>(null);
  const [repair, setRepair] = useState<Repair | null>(null);
  const [connection, setConnection] = useState<"connecting" | "ready" | "offline">("connecting");
  const [connectionError, setConnectionError] = useState("");
  const [reload, setReload] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [saveError, setSaveError] = useState("");
  const attempt = useRef<{ id: string; noticeId: string } | null>(null);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const previousStation = useRef<Station | null>(null);
  const stationButtons = useRef<Partial<Record<Station, HTMLButtonElement>>>({});

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        if (!isConfigured) throw new Error("Supabase settings are missing. See the project README.");
        await getGuest();
        const client = getClient();
        const [noticeList, lastRepair] = await Promise.all([
          client.from("agent_panic_notices").select(noticeFields).order("issued_on", { ascending: true }).returns<Notice[]>(),
          client.from("agent_panic_repairs").select(repairFields)
            .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle<Repair>(),
        ]);
        if (noticeList.error || !noticeList.data?.length || lastRepair.error) {
          throw new Error("Could not load the game records. Try reconnecting.");
        }
        if (!active) return;
        setNotices(noticeList.data);
        setRepair(lastRepair.data);
        setConnection("ready");
      } catch (error) {
        if (!active) return;
        setConnection("offline");
        setConnectionError(error instanceof Error ? error.message : "Could not connect. Try again.");
      }
    }

    void load();
    return () => { active = false; };
  }, [reload]);

  const nearby = stationIds.find((id) => distance(player, stations[id]) === 1);

  useEffect(() => {
    if (station) {
      previousStation.current = station;
      panelHeading.current?.focus();
    } else if (previousStation.current) {
      stationButtons.current[previousStation.current]?.focus();
      previousStation.current = null;
    }
  }, [station]);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      const key = event.key.toLowerCase();
      if (key === "escape" && station) {
        event.preventDefault();
        setStation(null);
        return;
      }
      if (station) {
        if (key === "tab" && panelRef.current) {
          const controls = [...panelRef.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
          const index = controls.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.shiftKey
            ? (index <= 0 ? controls.at(-1) : undefined)
            : (index < 0 || index === controls.length - 1 ? controls[0] : undefined);
          if (next) {
            event.preventDefault();
            next.focus();
          }
        }
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;

      if (key === "e" && nearby) {
        event.preventDefault();
        setStation(nearby);
      }
      const direction = directions[key];
      if (!direction) return;
      event.preventDefault();
      setPlayer((previous) => {
        const next = { x: previous.x + direction.x, y: previous.y + direction.y };
        return canStand(next) ? next : previous;
      });
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [nearby, station]);

  function openStation(id: Station) {
    const point = stations[id];
    if (distance(player, point) !== 1) setPlayer({ x: point.x, y: point.y + 1 });
    setStation(id);
  }

  function closeStation() {
    setStation(null);
  }

  function selectNotice(notice: Notice) {
    setSelected(notice);
    setSaveError("");
  }

  async function approveRepair() {
    if (!selected || submitting) return;
    const noticeId = selected.id;
    if (attempt.current?.noticeId !== noticeId) {
      attempt.current = { noticeId, id: crypto.randomUUID() };
    }
    const attemptId = attempt.current.id;
    setSubmitting(true);
    setSaveError("");

    try {
      const guest = await getGuest();
      const response = await fetch("/api/repair", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + guest.access_token },
        body: JSON.stringify({ attemptId, noticeId }),
        signal: AbortSignal.timeout(15000),
      });
      const payload = await response.json() as { repair?: Repair; error?: string };
      if (!response.ok || !payload.repair) throw new Error(payload.error || "Could not save your repair.");
      setRepair(payload.repair);
      setSelected(null);
      attempt.current = null;
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save your repair. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const passed = repair?.verdict === "passed";
  const pickupHours = repair?.pickup_hours || notices[0]?.pickup_hours;
  const marker = passed ? "clear" : "incident";

  return (
    <main className="shell">
      <div inert={station !== null}>
        <header className="mast">
          <div className="brand"><span className="brand-icon" aria-hidden="true"><i /><i /></span> AGENT PANIC</div>
          <span className="mast-right">FIELD OFFICE <b>01</b></span>
        </header>

        <section className="brief">
          <div>
            <p className="label"><span className={"live-dot " + marker} /> {passed ? "INCIDENT RESOLVED" : "INCIDENT OPEN"}</p>
            <h1>The Pickup <span>Mix-up</span></h1>
            <p>A robot put the wrong pickup hours on a bakery’s shop. Find the latest notice and approve the fix.</p>
          </div>
          <div className="brief-art">
            <Image src="/panic-bot.webp" alt="" width={120} height={120} className="mascot" priority />
            <div className={"brief-stamp " + marker}><span>MISSION STATUS</span><strong>{passed ? "Launch ready" : "Launch on hold"}</strong></div>
          </div>
        </section>

        <div className="workspace">
          <section className="office frame" aria-label="Office floor">
            <div className="frame-bar"><span><b className="small-square" /> OPERATIONS FLOOR</span><span>BAKERY ACCOUNT</span></div>
            <div className="floor-wrap">
              <div className="floor-wall" aria-hidden="true"><span>OPERATIONS</span><i /><i /><i /></div>
              <div className="floor" aria-label="Walkable office map">
                {Array.from({ length: 48 }, (_, index) => {
                  const point = { x: index % 8, y: Math.floor(index / 8) };
                  const rug = point.x >= 2 && point.x <= 4 && point.y >= 3 && point.y <= 4;
                  return <span key={index} className={"tile " + ((point.x + point.y) % 2 ? "dim" : "") + (rug ? " carpet" : "")}
                    style={isoPosition(point)} aria-hidden="true" />;
                })}
                <div className="sofa" style={isoPosition({ x: 3.5, y: 1 }, true)} aria-hidden="true"><i /><i /></div>
                <div className="plant" style={isoPosition(blocked[2], true)} aria-hidden="true"><i /><i /><i /></div>
                {stationIds.map((id) => (
                  <button
                    key={id}
                    ref={(element) => { if (element) stationButtons.current[id] = element; }}
                    type="button" style={isoPosition(stations[id], true)}
                    className={"station " + id + (nearby === id || station === id ? " active" : "")}
                    onClick={() => openStation(id)} aria-label={"Walk to " + stations[id].name}
                  >
                    <span className="desk" aria-hidden="true"><i /><i /></span>
                    <span className="station-label">{stations[id].name}</span>
                  </button>
                ))}
                {spotCheck && <div className="floor-bot" style={isoPosition(bot, true)} aria-hidden="true">
                  <span className="bot-sprite"><i /><b /><em style={{ backgroundColor: spotCheck.paint }} /></span>
                  {metBot && <span className="bot-question">?</span>}
                </div>}
                <div className="player" style={isoPosition(player, true)} aria-hidden="true">
                  <span className="avatar"><i /><b /><em /></span><small>YOU</small>
                </div>
              </div>
            </div>
            <div className="controls">
              <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrows</span>
              <span><kbd>E</kbd> {nearby ? "Open " + stations[nearby].name : "Interact nearby"}</span>
              <span>Click or tap a desk to walk there</span>
            </div>
          </section>

          <aside className="sidebar">
            {metBot && <section className="frame spot-check" aria-label="Robot spot check">
              <div className="frame-bar"><span><b className="small-square" /> ROBOT SPOT CHECK</span><span>{spotCheck ? (spotCheckIndex + 1) + " / " + spotChecks.length : "COMPLETE"}</span></div>
              {spotCheck ? <div className="spot-content">
                <div className="spot-message">
                  <span className="carried-ball" style={{ backgroundColor: spotCheck.paint }} aria-hidden="true" />
                  <div><span className="sr-only">The robot is holding a {spotCheck.color} ball. </span><strong>“Is this {spotCheck.guess}?”</strong></div>
                </div>
                {spotCheckFeedback === "correct" ? <>
                  <p className="spot-clear" role="status">Good catch. It’s {spotCheck.color}.</p>
                  <button type="button" className="quiet" onClick={() => { setSpotCheckIndex(spotCheckIndex + 1); setSpotCheckFeedback(null); }}>{spotCheckIndex === spotChecks.length - 1 ? "Finish spot check" : "Next spot check"}</button>
                </> : <>
                  {spotCheckFeedback === "wrong" && <p className="spot-wrong" role="status">Look at the ball again. Robots can be confidently wrong.</p>}
                  <div className="spot-actions">
                    <button type="button" className="quiet" onClick={() => setSpotCheckFeedback("wrong")}>Yes, {spotCheck.guess}</button>
                    <button type="button" className="quiet" onClick={() => setSpotCheckFeedback("correct")}>No, {spotCheck.color}</button>
                  </div>
                </>}
              </div> : <p className="spot-content spot-clear" role="status">✓ You caught both mistakes.</p>}
            </section>}
            <section className="frame preview" aria-label="Storefront snapshot">
              <div className="frame-bar"><span><b className="small-square" /> LIVE SHOP PREVIEW</span><span className={marker}>{passed ? "REPAIRED" : "FLAGGED"}</span></div>
              <div className="shop">
                <div className="shop-sign"><span className="shop-emblem" aria-hidden="true">✦</span><div><span>WEEKEND PREORDERS</span><h2>Crumb &amp; Clover</h2></div></div>
                <div className="hours">
                  <span>COLLECTION WINDOW</span>
                  <strong>{pickupHours || "Waiting for shop records"}</strong>
                  <span>{passed ? "Owner’s updated hours" : "Hours posted by the storefront robot"}</span>
                </div>
              </div>
            </section>

            <section className="frame log" aria-label="Mission log">
              <div className="frame-bar"><span><b className="small-square" /> INCIDENT LOG</span><span>01</span></div>
              <ul>
                <li><span className="event-icon">!</span><div><strong>Robot used the original memo</strong><span>Saturday pickup hours need review.</span></div></li>
                {selected && <li><span className="event-icon evidence">↳</span><div><strong>Notice selected</strong><span>{selected.title}</span></div></li>}
                {repair && <li><span className={"event-icon " + (passed ? "success" : "")}>{passed ? "✓" : "×"}</span><div><strong>{passed ? "QA passed. Shop ready." : "QA failed. Outdated notice."}</strong><span>Result saved in Supabase.</span></div></li>}
              </ul>
            </section>
          </aside>
        </div>

        <footer className="footer">
          <span>Simulated robots · Fictional bakery</span>
          <span className="connection" role="status"><span className={"live-dot " + (connection === "ready" ? "clear" : "incident")} /> {connection === "ready" ? "Supabase connected" : connection === "connecting" ? "Connecting to Supabase" : connectionError}</span>
          {connection === "offline" && <button type="button" className="quiet" onClick={() => { setConnection("connecting"); setReload(reload + 1); }}>Reconnect</button>}
        </footer>
      </div>

      {station && (
        <div className="overlay">
          <section className="station-panel frame" role="dialog" aria-modal="true" aria-labelledby="station-title" ref={panelRef}>
            <div className="frame-bar"><span><b className="small-square" /> {stations[station].name.toUpperCase()}</span><button type="button" className="close" aria-label="Close station" onClick={closeStation}>×</button></div>
            <div className="panel-content">
              {station === "records" && <>
                <h2 id="station-title" ref={panelHeading} tabIndex={-1}>Find the latest notice</h2>
                <p>Compare the two records. Choose the one that should control Saturday’s pickup hours.</p>
                {connection !== "ready" && <p role="status">{connection === "connecting" ? "Loading records…" : connectionError}</p>}
                <div className="notice-list">
                  {notices.map((notice) => <button type="button" key={notice.id} className="notice" aria-pressed={selected?.id === notice.id} disabled={submitting} onClick={() => selectNotice(notice)}>
                    <span>{dateLabel(notice.issued_on)}</span><strong>{notice.title}</strong><span>{notice.pickup_hours}</span><small>{notice.note}</small>
                  </button>)}
                </div>
                <button type="button" className="primary" disabled={!selected} onClick={() => openStation("qa")}>Walk to quality check <span aria-hidden="true">→</span></button>
              </>}
              {station === "terminal" && <>
                <h2 id="station-title" ref={panelHeading} tabIndex={-1}>Crumb &amp; Clover storefront</h2>
                <p>Customers currently see <strong>{pickupHours || "pending pickup hours"}</strong>.</p>
                <p>{passed ? "The storefront now reflects the owner’s updated instructions." : "Check the Records desk for the owner’s most recent instructions."}</p>
                <button type="button" className="primary" onClick={() => openStation("records")}>Walk to records <span aria-hidden="true">→</span></button>
              </>}
              {station === "qa" && <>
                <h2 id="station-title" ref={panelHeading} tabIndex={-1}>Approve a repair</h2>
                {selected ? <p>Apply <strong>{selected.pickup_hours}</strong> from <strong>{selected.title}</strong> to the storefront?</p> :
                  <p>{passed ? "QA passed. The bakery’s collection hours are correct." : "Bring a notice from the Records desk to review the pickup hours."}</p>}
                {repair?.verdict === "failed" && <p className="panel-alert" role="status">The last repair used an outdated notice. Check the dates and try again.</p>}
                {passed && !selected && <p className="panel-success" role="status">Launch ready. Your repair is saved.</p>}
                {saveError && <p className="panel-alert" role="alert">{saveError}</p>}
                <div className="panel-actions">
                  <button type="button" className="quiet" onClick={() => openStation("records")}>Walk to records</button>
                  <button type="button" className="primary" disabled={!selected || submitting || connection !== "ready"} onClick={() => void approveRepair()}>{submitting ? "Saving…" : "Approve and run QA"}</button>
                </div>
              </>}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
