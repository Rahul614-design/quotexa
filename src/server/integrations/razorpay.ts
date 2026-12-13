import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/server/env";
import { UserFacingError } from "@/server/errors";

/**
 * Razorpay (payment links now, subscriptions later).
 *
 * Configuration (server only, never NEXT_PUBLIC_):
 *   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET  API keys from Razorpay Dashboard > Settings > API Keys
 *   RAZORPAY_WEBHOOK_SECRET               the secret typed when adding the webhook
 * Without the keys every Razorpay feature stays hidden and the webhook answers 503.
 * Card details never touch Quotexa: customers pay on Razorpay's own page.
 */
export const isRazorpayConfigured = () => Boolean(serverEnv.razorpayKeyId && serverEnv.razorpayKeySecret && serverEnv.razorpayWebhookSecret);

const API = "https://api.razorpay.com/v1";

export async function razorpayRequest<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const id = serverEnv.razorpayKeyId;
  const secret = serverEnv.razorpayKeySecret;
  if (!id || !secret) throw new UserFacingError("Online payments are not set up yet.");
  const res = await fetch(`${API}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string; code?: string } };
  if (!res.ok) {
    console.error("[razorpay]", res.status, json.error?.code, json.error?.description);
    throw new UserFacingError(`Razorpay refused the request: ${json.error?.description ?? `HTTP ${res.status}`}`);
  }
  return json;
}

export type PaymentLinkInput = {
  amountPaise: number;
  description: string;
  referenceId: string;
  customer: { name: string; email?: string | null; contact?: string | null };
  callbackUrl?: string;
  expireBy?: number;
};

export async function createPaymentLink(input: PaymentLinkInput) {
  return razorpayRequest<{ id: string; short_url: string; status: string }>("/payment_links", {
    method: "POST",
    body: {
      amount: input.amountPaise,
      currency: "INR",
      accept_partial: false,
      description: input.description.slice(0, 2048),
      reference_id: input.referenceId.slice(0, 40),
      customer: { name: input.customer.name, ...(input.customer.email ? { email: input.customer.email } : {}), ...(input.customer.contact ? { contact: input.customer.contact } : {}) },
      notify: { sms: false, email: false },
      reminder_enable: false,
      ...(input.expireBy ? { expire_by: input.expireBy } : {}),
      ...(input.callbackUrl ? { callback_url: input.callbackUrl, callback_method: "get" } : {}),
    },
  });
}

export async function cancelPaymentLink(id: string) {
  return razorpayRequest<{ id: string; status: string }>(`/payment_links/${encodeURIComponent(id)}/cancel`, { method: "POST", body: {} });
}

/** Checks the X-Razorpay-Signature header: HMAC-SHA256 of the raw body with the webhook secret. */
export function verifyWebhookSignature(rawBody: string, signature: string | null, secret = serverEnv.razorpayWebhookSecret): boolean {
  if (!secret || !signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Rupees string ("1234.50") to integer paise without floating point. */
export function toPaise(amount: string | number): number {
  const s = typeof amount === "number" ? amount.toFixed(2) : amount.trim();
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new Error(`Invalid amount ${s}`);
  return Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
}

type RazorpayPlan = { id: string; period: string; interval: number; item: { amount: number; currency: string } };

/** Fetches a Razorpay plan, or null when it does not exist (deleted, or made with other keys). */
export async function fetchPlan(id: string): Promise<RazorpayPlan | null> {
  try {
    return await razorpayRequest<RazorpayPlan>(`/plans/${encodeURIComponent(id)}`);
  } catch (e) {
    console.warn("[razorpay] plan lookup failed", id, e instanceof Error ? e.message : e);
    return null;
  }
}

export async function createPlan(input: { name: string; yearly: boolean; amountPaise: number; quotexaPlanId: string }) {
  return razorpayRequest<RazorpayPlan>("/plans", {
    method: "POST",
    body: {
      period: input.yearly ? "yearly" : "monthly",
      interval: 1,
      item: { name: `Quotexa ${input.name} (${input.yearly ? "yearly" : "monthly"})`.slice(0, 100), amount: input.amountPaise, currency: "INR" },
      notes: { quotexa_plan_id: input.quotexaPlanId },
    },
  });
}

/**
 * Returns a Razorpay plan id that charges exactly this price for this cycle.
 * Reuses the saved id when it still matches; otherwise (no id yet, or the price
 * was changed in /admin/plans) creates a new Razorpay plan. Razorpay plans can't
 * be edited, so a price change always means a new plan; existing subscribers
 * stay on their old price.
 */
export async function ensurePlan(input: { savedId: string | null; name: string; yearly: boolean; amountPaise: number; quotexaPlanId: string }): Promise<{ id: string; created: boolean }> {
  if (input.savedId) {
    const existing = await fetchPlan(input.savedId);
    const period = input.yearly ? "yearly" : "monthly";
    if (existing && existing.item.amount === input.amountPaise && existing.item.currency === "INR" && existing.period === period && existing.interval === 1) {
      return { id: existing.id, created: false };
    }
  }
  const plan = await createPlan(input);
  return { id: plan.id, created: true };
}

/** Subscriptions: one Razorpay subscription per organization, on the Razorpay plan for its chosen cycle. */
export async function createSubscription(input: { razorpayPlanId: string; yearly: boolean; organizationId: string; planId: string }) {
  return razorpayRequest<{ id: string; short_url: string; status: string }>("/subscriptions", {
    method: "POST",
    body: {
      plan_id: input.razorpayPlanId,
      total_count: input.yearly ? 10 : 120,
      customer_notify: 1,
      notes: { organization_id: input.organizationId, plan_id: input.planId },
    },
  });
}

export async function cancelSubscription(id: string, atCycleEnd = true) {
  return razorpayRequest<{ id: string; status: string }>(`/subscriptions/${encodeURIComponent(id)}/cancel`, { method: "POST", body: { cancel_at_cycle_end: atCycleEnd ? 1 : 0 } });
}
