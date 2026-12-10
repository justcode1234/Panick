"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { officeFetch } from "../../../lib/orchestrator/browser";
import type { Run } from "../../../lib/orchestrator/model";
import Storefront from "../../orchestrator/storefront";

export default function ShopPage({ id }: { id: string }) {
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await officeFetch("/api/orchestrator/" + id);
        const payload = await response.json() as { run?: Run; error?: string };
        if (!response.ok || !payload.run) throw new Error(payload.error || "This shift’s storefront is unavailable.");
        if (active) setRun(payload.run);
      } catch (failure) {
        if (active) setError(failure instanceof Error ? failure.message : "Could not load the storefront.");
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 7000);
    return () => { active = false; window.clearInterval(timer); };
  }, [id]);
  const shop = run?.state.storefront;
  return <main className="agency-shell agency-standalone-shop">
    <header className="agency-top"><Link href={"/office?run=" + encodeURIComponent(id)}>← Back to the office</Link><span>AGENT PANIC · PRIVATE SHOP</span></header>
    {error && <p role="alert" className="agency-warning">{error}</p>}
    {shop ? <Storefront shop={shop.draft} revision={shop.revision} approved={shop.approved} practice={!shop.metrics}
      checkout={run?.state.checkout ?? null} /> : !error && <p>Waiting for the storefront draft…</p>}
  </main>;
}
