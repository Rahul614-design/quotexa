/** WhatsApp message log and monthly allowance. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, asUser, closePool, createOrg, createUser, hasTestDb, pgError } from "../support/db";

const d = hasTestDb ? describe : describe.skip;
let owner: string, org: string;

const svc = <T,>(sql: string, params: unknown[] = []) => asUser(null, async (q) => q<T>(sql, params), { role: "service_role", commit: true });

d("whatsapp", () => {
  beforeAll(async () => {
    owner = (await createUser()).id;
    org = await createOrg(owner, "WhatsApp Co");
  });
  afterAll(closePool);

  it("keeps the message log away from browser roles", async () => {
    const err = await pgError(() => asUser(owner, (q) => q("select * from public.whatsapp_messages")));
    expect(err?.message).toMatch(/permission denied/);
    const rpc = await pgError(() => asUser(owner, (q) => q("select public.use_whatsapp_quota($1)", [org])));
    expect(rpc?.message).toMatch(/permission denied/);
  });

  it("counts messages against the plan allowance and refunds failures", async () => {
    const [{ use_whatsapp_quota: first }] = await svc<{ use_whatsapp_quota: number }>("select public.use_whatsapp_quota($1)", [org]);
    expect(first).toBe(1);
    await svc("select public.refund_whatsapp_quota($1)", [org]);
    const [{ org_usage: u }] = await asUser(owner, (q) => q<{ org_usage: Record<string, number> }>("select public.org_usage($1)", [org]));
    expect(Number(u.whatsapp_this_month)).toBe(0);

    const [{ id: plan }] = await admin<{ id: string }>(`select plan_id as id from public.organization_subscriptions where organization_id = $1`, [org]);
    const [{ limits }] = await admin<{ limits: Record<string, number> }>(`select limits from public.subscription_plans where id = $1`, [plan]);
    expect(limits.max_whatsapp_per_month).toBe(300);
    await admin(`insert into public.subscription_usage (organization_id, period_start, whatsapp_sent) values ($1, date_trunc('month', now() at time zone 'Asia/Kolkata')::date, 300)
                 on conflict (organization_id, period_start) do update set whatsapp_sent = 300`, [org]);
    const over = await pgError(() => svc("select public.use_whatsapp_quota($1)", [org]));
    expect(over?.message).toMatch(/300 WhatsApp messages a month/);
  });

  it("refuses plans without WhatsApp", async () => {
    const other = await createOrg((await createUser()).id, "Starter Co");
    await admin(`update public.organization_subscriptions set plan_id = (select id from public.subscription_plans where code = 'starter'), status = 'active' where organization_id = $1`, [other]);
    const err = await pgError(() => svc("select public.use_whatsapp_quota($1)", [other]));
    expect(err?.message).toMatch(/Professional plan/);
  });

  it("checks phone numbers and statuses", async () => {
    const bad = await pgError(() => admin(`insert into public.whatsapp_messages (organization_id, to_phone, template) values ($1, '+91 98', 'quotation')`, [org]));
    expect(bad?.message).toMatch(/check constraint/);
    const badStatus = await pgError(() => admin(`insert into public.whatsapp_messages (organization_id, to_phone, template, status) values ($1, '919876543210', 'quotation', 'lost')`, [org]));
    expect(badStatus?.message).toMatch(/check constraint/);
  });
});
