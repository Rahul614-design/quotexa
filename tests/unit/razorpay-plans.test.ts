import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensurePlan } from "@/server/integrations/razorpay";

type Call = { url: string; method: string; body: unknown };

function mockRazorpay(existing: Record<string, { amount: number; period: string }>) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const method = init.method ?? "GET";
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const id = url.split("/plans/")[1];
    if (method === "GET" && id) {
      const p = existing[id];
      if (!p) return new Response(JSON.stringify({ error: { code: "BAD_REQUEST_ERROR", description: "The id provided does not exist" } }), { status: 400 });
      return new Response(JSON.stringify({ id, period: p.period, interval: 1, item: { amount: p.amount, currency: "INR" } }));
    }
    return new Response(JSON.stringify({ id: "plan_new123", period: "monthly", interval: 1, item: { amount: 0, currency: "INR" } }));
  });
  return calls;
}

describe("Razorpay plans for Quotexa plans", () => {
  beforeEach(() => {
    process.env.RAZORPAY_KEY_ID = "rzp_test_x";
    process.env.RAZORPAY_KEY_SECRET = "secret";
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
  });

  it("reuses a saved Razorpay plan whose price and cycle still match", async () => {
    const calls = mockRazorpay({ plan_old: { amount: 149900, period: "monthly" } });
    const r = await ensurePlan({ savedId: "plan_old", name: "Professional", yearly: false, amountPaise: 149900, quotexaPlanId: "q1" });
    expect(r).toEqual({ id: "plan_old", created: false });
    expect(calls.map((c) => c.method)).toEqual(["GET"]);
  });

  it("creates a new Razorpay plan when none is saved or the price changed", async () => {
    let calls = mockRazorpay({});
    expect(await ensurePlan({ savedId: null, name: "Business", yearly: true, amountPaise: 3999000, quotexaPlanId: "q2" })).toEqual({ id: "plan_new123", created: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "POST", body: { period: "yearly", interval: 1, item: { amount: 3999000, currency: "INR", name: "Quotexa Business (yearly)" } } });

    calls = mockRazorpay({ plan_old: { amount: 99900, period: "monthly" } });
    expect((await ensurePlan({ savedId: "plan_old", name: "Starter", yearly: false, amountPaise: 49900, quotexaPlanId: "q3" })).created).toBe(true);
    expect(calls.map((c) => c.method)).toEqual(["GET", "POST"]);
  });
});
