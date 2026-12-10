import "server-only";
import Stripe from "stripe";
import { admin, mergeResult } from "./server";
import { checkoutStatus, RuleError } from "./rules";
import type { Run } from "./model";

export function stripeClient() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !/^[rs]k_test_/.test(key)) throw new RuleError("A Stripe sandbox key is required.", 503);
  return new Stripe(key, { maxNetworkRetries: 1, timeout: 12000 });
}

function checkoutBase() {
  const configured = process.env.APP_BASE_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : null) ||
    (process.env.NODE_ENV === "development" ? "http://localhost:3000" : null);
  if (!configured) throw new RuleError("Configure the public application URL for Stripe redirects.", 503);
  const url = new URL(configured);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
    throw new RuleError("Stripe checkout requires a valid HTTPS application URL.", 503);
  }
  return url.origin;
}

export async function openCheckout(player: string, run: Run) {
  const { checkout, quote, storefront } = run.state;
  if (!checkout || checkout.status !== "creating" || !quote || quote.id !== checkout.quoteId || !storefront?.approved) return run;
  const db = admin();
  const endpoint = checkoutBase();
  const success = new URL("/office", endpoint);
  success.searchParams.set("run", run.id);
  success.searchParams.set("result", "waiting");
  const cancel = new URL(success);
  cancel.searchParams.set("result", "cancelled");
  const stripe = stripeClient();
  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: "payment", client_reference_id: run.id,
      metadata: { agent_panic_attempt: checkout.id },
      line_items: [{ quantity: 1, price_data: { currency: "sgd", unit_amount: quote.priceMinor,
        product_data: { name: storefront.draft.product } } }],
      success_url: success.toString(), cancel_url: cancel.toString(),
      integration_identifier: "agentpanic.jwrpdnkg",
    }, { idempotencyKey: "agent-panic-" + checkout.id });
  } catch {
    // Retry this same attempt and Stripe idempotency key after uncertain provider failures.
    throw new RuleError("Stripe could not open the sandbox checkout. Retry opening this attempt.", 503);
  }
  if (session.livemode || !session.url || session.amount_total !== quote.priceMinor || session.currency !== "sgd") {
    throw new RuleError("Stripe’s checkout does not match the approved sandbox quote.", 503);
  }
  const linked = await db.from("ap_checkout_attempts").update({ stripe_id: session.id, status: "open" })
    .eq("id", checkout.id).eq("run_id", run.id).is("stripe_id", null);
  if (linked.error) throw new RuleError("The checkout could not be saved. Retry opening the same attempt.", 503);
  return mergeResult(player, run.id, "checkout_opened", (state) => checkoutStatus(state, checkout.id,
    { status: "open", stripeId: session.id, url: session.url ?? undefined }, "Stripe sandbox checkout is open."));
}

type SupportedEvent = "checkout.session.completed" | "checkout.session.async_payment_succeeded" |
  "checkout.session.async_payment_failed" | "checkout.session.expired";

const supported = new Set<string>(["checkout.session.completed", "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed", "checkout.session.expired"]);

export async function handleEvent(body: string, signature: string) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new RuleError("Stripe webhook signing is unconfigured.", 503);
  let event: Stripe.Event;
  try {
    event = stripeClient().webhooks.constructEvent(body, signature, secret);
  } catch {
    throw new RuleError("Invalid Stripe webhook signature.", 400);
  }
  if (event.livemode) throw new RuleError("Only sandbox payment events are accepted.", 400);
  if (!supported.has(event.type)) return "ignored";
  const type = event.type as SupportedEvent;
  const session = event.data.object as Stripe.Checkout.Session;
  const id = session.metadata?.agent_panic_attempt;
  if (!id || !/^[a-f\d-]{36}$/i.test(id) || session.livemode || session.mode !== "payment") return "ignored";
  if (session.amount_total === null || !session.currency) throw new RuleError("Missing Stripe amount or currency.", 400);
  const status = type === "checkout.session.expired" ? "expired"
    : type === "checkout.session.async_payment_failed" ? "failed"
    : session.payment_status === "paid" ? "paid" : "pending";
  const payment = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null;
  const result = await admin().rpc("ap_record_stripe_event", { p_event: event.id, p_type: type, p_attempt: id,
    p_stripe: session.id, p_payment: payment, p_amount: session.amount_total, p_currency: session.currency, p_status: status });
  if (result.error || result.data === "unlinked") throw new RuleError("Order confirmation should be retried.", 503);
  if (result.data === "mismatch") throw new RuleError("Stripe event differs from the stored quote.", 400);
  return result.data as string;
}
