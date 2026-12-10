import { createClient } from "@supabase/supabase-js";

export type Notice = {
  id: string;
  title: string;
  issued_on: string;
  pickup_hours: string;
  note: string;
};

export type Repair = {
  id: string;
  notice_id: string;
  pickup_hours: string;
  verdict: "passed" | "failed";
  created_at: string;
};

export const noticeFields = "id,title,issued_on,pickup_hours,note";
export const repairFields = "id,notice_id,pickup_hours,verdict,created_at";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const isConfigured = Boolean(url && publishableKey);

export function createGameClient(key = publishableKey, persistent = false) {
  if (!url || !key) throw new Error("Supabase settings are missing.");
  return createClient(url, key, {
    auth: { persistSession: persistent, autoRefreshToken: persistent, detectSessionInUrl: false },
  });
}
