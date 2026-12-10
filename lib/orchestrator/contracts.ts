import { z } from "zod";
import { taskNames } from "./model";

export const requestId = z.uuid();
export const taskId = z.enum(Object.keys(taskNames) as [keyof typeof taskNames, ...(keyof typeof taskNames)[]]);
export const factId = z.enum(["product", "retail", "currency", "warranty", "fulfillment"]);
const short = z.string().trim().min(1).max(160);
export const briefFormat = z.object({ goal: z.string(), product: z.string(), currency: z.enum(["SGD", "USD"]), fulfillment: z.string(), warranty: z.boolean() });
export const layoutFormat = z.object({ theme: z.enum(["midnight", "studio"]), audience: z.string(), rationale: z.string() });
export const missionId = z.enum(["first-sale", "flower-power", "catalogue-chaos"]);
export const shopFormat = z.object({
  title: z.string(),
  headline: z.string(),
  description: z.string(),
  product: z.string(),
  theme: z.enum(["midnight", "studio"]),
  priceMinor: z.number().int().nullable(),
  currency: z.string().nullable(),
  warranty: z.string().nullable(),
  fulfillment: z.string().nullable(),
});
export const ownerFormat = z.object({
  reply: z.string(),
  topics: z.array(factId),
  offerThemes: z.boolean(),
});
export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("approve_brief"), brief: z.object({
    goal: short, product: short, currency: z.enum(["SGD", "USD"]), fulfillment: short, warranty: z.boolean(),
  }) }),
  z.object({ type: z.literal("ask_owner"), question: z.string().trim().min(2).max(380) }),
  z.object({ type: z.literal("record_fact"), fact: factId }),
  z.object({ type: z.literal("pick_theme"), theme: z.enum(["midnight", "studio"]) }),
  z.object({ type: z.literal("assign"), task: taskId }),
  z.object({ type: z.literal("edit_task"), task: taskId, objective: short, instructions: z.string().trim().max(400) }),
  z.object({ type: z.literal("approve_inputs"), task: taskId }),
  z.object({ type: z.literal("start_task"), task: taskId }),
  z.object({ type: z.literal("cancel_task"), task: taskId }),
  z.object({ type: z.literal("reject_output"), task: taskId }),
  z.object({ type: z.literal("draft_brief") }),
  z.object({ type: z.literal("design") }),
  z.object({ type: z.literal("approve_layout"), theme: z.enum(["midnight", "studio"]) }),
  z.object({ type: z.literal("search"), query: z.string().trim().min(3).max(160), filters: z.object({
    currentOnly: z.boolean(), kind: z.enum(["all", "catalogue", "policy", "supplier"]), limit: z.number().int().min(1).max(8),
  }) }),
  z.object({ type: z.literal("approve_evidence"), ids: z.array(z.string().max(64)).min(1).max(6) }),
  z.object({ type: z.literal("approve_context"), choices: z.array(z.object({
    sourceId: z.string().max(64), mode: z.enum(["keep", "compact", "discard"]),
    summary: z.string().trim().max(220).optional(),
    facts: z.array(factId).max(5), pinned: z.boolean(),
  })).min(1).max(14) }),
  z.object({ type: z.literal("generate") }),
  z.object({ type: z.literal("approve_storefront"), draftRevision: z.number().int().nonnegative() }),
  z.object({ type: z.literal("run_qa") }),
  z.object({ type: z.literal("reject_quote") }),
  z.object({ type: z.literal("revise_quote"), priceMinor: z.number().int().min(50).max(20000), currency: z.enum(["SGD", "USD"]) }),
  z.object({ type: z.literal("checkout"), quoteId: requestId }),
  z.object({ type: z.literal("abandon_checkout") }),
  z.object({ type: z.literal("finish") }),
  z.object({ type: z.literal("finish_practice") }),
]);
export type Action = z.infer<typeof actionSchema>;
export const actionRequest = z.object({
  id: requestId,
  revision: z.number().int().nonnegative(),
  action: actionSchema,
});
export type ActionRequest = z.infer<typeof actionRequest>;
