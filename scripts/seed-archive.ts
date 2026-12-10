import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import { missionOrder } from "../lib/orchestrator/model";
import { scenario } from "../lib/orchestrator/scenario";

async function main() {
  loadEnvConfig(process.cwd());
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const archiveOnly = process.argv.includes("--records-only");
  if (!url || !secret) throw Error("Set the Supabase URL and server key.");
  if (!archiveOnly && !process.env.OPENAI_API_KEY) throw Error("Set OPENAI_API_KEY to seed genuine vectors.");
  const db = createClient(url, secret, { auth: { persistSession: false } });
  const docs = missionOrder.flatMap((id) => scenario(id).documents);
  const model = process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";
  let vectors: number[][] = [];
  if (!archiveOnly) {
    const response = await new OpenAI({ timeout: 25000, maxRetries: 0 }).embeddings.create({
      model, dimensions: 1536, input: docs.map((doc) => doc.title + "\n" + doc.content),
    });
    vectors = [...response.data].sort((a, b) => a.index - b.index).map((entry) => entry.embedding);
    if (vectors.length !== docs.length || vectors.some((entry) => entry.length !== 1536)) throw Error("Unexpected embedding size or count.");
  }
  const rows = docs.flatMap(({ issuedOn, current, ...doc }, index) => {
    const record = { ...doc, issued_on: issuedOn, is_current: current };
    return [
      { ...record, embedding_model: "archive", embedding: null },
      ...(archiveOnly ? [] : [{ ...record, embedding_model: model, embedding: JSON.stringify(vectors[index]) }]),
    ];
  });
  const result = await db.from("ap_chunks").upsert(rows, { onConflict: "business,mission_version,embedding_model,id" });
  if (result.error) throw Error("Archive write failed: " + result.error.code + " " + result.error.message);
  console.log(archiveOnly ? "Seeded " + docs.length + " archive records. Vector search requires an OpenAI key and a vector seed." :
    "Seeded " + docs.length + " documents with genuine " + model + " vectors.");
}
void main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Archive seed failed."); process.exitCode = 1; });
