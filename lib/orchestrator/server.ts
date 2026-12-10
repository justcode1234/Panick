import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createGameClient } from "../supabase";
import type { ActionRequest } from "./contracts";
import { missions, newMission, type MissionId, type MissionState, type Run } from "./model";
import { RuleError } from "./rules";

export function admin() {
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new RuleError("Supabase’s server credential is missing.", 503);
  return createGameClient(secret);
}

export function capabilities() {
  return {
    openai: Boolean(process.env.OPENAI_API_KEY),
    stripe: /^[rs]k_test_/.test(process.env.STRIPE_SECRET_KEY || "") && Boolean(process.env.STRIPE_WEBHOOK_SECRET),
  };
}

export async function guest(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  if (!authorization.startsWith("Bearer ") || authorization.length > 8192) throw new RuleError("Start a guest session first.", 401);
  const { data, error } = await createGameClient().auth.getUser(authorization.slice(7));
  if (!data.user) throw new RuleError("Supabase could not verify your guest session.", error?.status && error.status >= 500 ? 503 : 401);
  return data.user.id;
}

export async function payload(request: Request) {
  if (Number(request.headers.get("content-length")) > 16000) throw new RuleError("This action is too large.", 413);
  const text = await request.text();
  if (text.length > 16000) throw new RuleError("This action is too large.", 413);
  try { return JSON.parse(text) as unknown; } catch { throw new RuleError("Invalid action JSON.", 400); }
}

export async function readRun(player: string, id: string): Promise<Run> {
  const result = await admin().from("ap_runs").select("id,revision,state").eq("player_id", player).eq("id", id).maybeSingle<Run>();
  if (result.error) throw new RuleError("Could not read the mission. Try again.", 503);
  if (!result.data) throw new RuleError("Mission not found.", 404);
  return result.data;
}

export async function savedRuns(player: string) {
  const result = await admin().from("ap_runs").select("id,revision,state").eq("player_id", player)
    .order("updated_at", { ascending: false }).limit(12).returns<Run[]>();
  if (result.error) throw new RuleError("Could not read saved shifts.", 503);
  return (result.data ?? []).map(({ id, state }) => ({ id, missionId: state.missionId, complete: Boolean(state.report), score: state.report?.total }));
}

export async function startRun(player: string, missionId: MissionId) {
  const result = await admin().from("ap_runs").insert({ player_id: player, mission: missionId,
    mission_version: missions[missionId].version, state: newMission(missionId) }).select("id,revision,state").single<Run>();
  if (result.error || !result.data) throw new RuleError("Could not start the shift. Try again.", 503);
  return result.data;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.entries(value).filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => JSON.stringify(key) + ":" + canonical(item)).join(",") + "}";
  }
  return JSON.stringify(value) ?? "null";
}

export async function repeated(run: Run, request: ActionRequest) {
  const result = await admin().from("ap_actions").select("action").eq("run_id", run.id).eq("request_id", request.id).maybeSingle();
  if (result.error) throw new RuleError("Could not verify the action. Retry.", 503);
  if (!result.data) return false;
  if (canonical(result.data.action) !== canonical(request.action)) throw new RuleError("This request ID was used for another action.");
  return true;
}

export async function saveStep(player: string, runId: string, revision: number, id: string, action: unknown,
  state: MissionState, attempt?: { id: string; quoteId: string; priceMinor: number; currency: string }) {
  const result = await admin().rpc("ap_apply_step", {
    p_run: runId, p_player: player, p_revision: revision, p_request: id, p_action: action, p_state: state, p_attempt: attempt ?? null,
  });
  if (result.error?.code === "40001") throw new RuleError("The shift changed. Review the latest revision and retry.");
  if (result.error || !result.data) throw new RuleError("Could not save the action. Retry.", 503);
  return result.data as { applied: boolean; revision: number };
}

export async function mergeResult(player: string, runId: string, reason: string, reducer: (state: MissionState) => MissionState | null) {
  for (let retry = 0; retry < 4; retry++) {
    const run = await readRun(player, runId);
    const state = reducer(run.state);
    if (!state) return run;
    try {
      await saveStep(player, runId, run.revision, randomUUID(), { reason }, state);
      return await readRun(player, runId);
    } catch (error) {
      if (!(error instanceof RuleError && error.status === 409)) throw error;
    }
  }
  throw new RuleError("The office was busy. Reopen the shift to check the current status.");
}

export function fail(error: unknown, run?: Run) {
  if (error instanceof RuleError) return NextResponse.json({ error: error.message, run }, { status: error.status });
  return NextResponse.json({ error: "The office service is temporarily unavailable. Retry.", run }, { status: 503 });
}
