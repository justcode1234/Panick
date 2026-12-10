import { createGameClient } from "../supabase";

let gameClient: ReturnType<typeof createGameClient> | undefined;
let signingIn: ReturnType<typeof connect> | undefined;

export function officeClient() {
  gameClient ??= createGameClient(undefined, true);
  return gameClient;
}

async function connect() {
  const client = officeClient();
  const { data } = await client.auth.getSession();
  if (data.session) return data.session.access_token;
  const guest = await client.auth.signInAnonymously();
  if (!guest.data.session) throw new Error("Guest sign-in is unavailable. Retry or check Supabase anonymous Auth.");
  return guest.data.session.access_token;
}

export function officeToken() {
  signingIn ??= connect().finally(() => { signingIn = undefined; });
  return signingIn;
}

export async function officeFetch(path: string, body?: unknown) {
  const authorization = "Bearer " + await officeToken();
  return fetch(path, { method: body === undefined ? "GET" : "POST", cache: "no-store",
    headers: { authorization, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
}
