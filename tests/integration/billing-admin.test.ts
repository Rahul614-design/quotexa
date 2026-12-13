/** Plan usage, plan changes, Razorpay subscription events, trial expiry and platform admin access. */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, admin, asUser, closePool, createOrg, createUser, hasTestDb, pgError } from "../support/db";

const d = hasTestDb ? describe : describe.skip;
let owner: string, outsider: string, platformAdmin: string, org: string;
let starter: string, paid: string;

const svc = <T,>(sql: string, params: unknown[] = []) => asUser(null, async (q) => q<T>(sql, params), { role: "service_role", commit: true });
const liveNow = async () => (await admin<{ live: boolean }>(`select public.org_subscription_live($1) as live`, [org]))[0].live;
const sub = async () => (await admin<{ status: string; plan_id: string; pending_plan_id: string | null; billing_cycle: string }>(`select status, plan_id, pending_plan_id, billing_cycle from public.organization_subscriptions where organization_id = $1`, [org]))[0];

d("billing and platform admin", () => {
  beforeAll(async () => {
    [owner, outsider, platformAdmin] = (await Promise.all([createUser(), createUser(), createUser()])).map((u) => u.id);
    org = await createOrg(owner, "Billing Co");
    await admin(`insert into public.platform_admins (user_id) values ($1)`, [platformAdmin]);
    [{ id: starter }] = await admin<{ id: string }>(
      `insert into public.subscription_plans (code, name, price_monthly, price_yearly, limits, sort_order) values ($1, 'Starter', 0, 0, '{"max_users": 3}', 98) returning id`,
      [`free_${randomUUID().slice(0, 8)}`],
    );
    [{ id: paid }] = await admin<{ id: string }>(
      `insert into public.subscription_plans (code, name, price_monthly, price_yearly, limits, features, sort_order) values ($1, 'Paid test', 999, 9990, '{"max_users": 50}', '{"approvals": true}', 99) returning id`,
      [`paid_${randomUUID().slice(0, 8)}`],
    );
  });
  afterAll(closePool);

  it("reports usage to members and nobody else", async () => {
    const [{ org_usage: u }] = await asUser(owner, (q) => q<{ org_usage: Record<string, number> }>("select public.org_usage($1)", [org]));
    expect(Number(u.users)).toBe(1);
    expect(u).toHaveProperty("quotations_this_month");
    const [{ org_usage: none }] = await asUser(outsider, (q) => q<{ org_usage: unknown }>("select public.org_usage($1)", [org]));
    expect(none).toBeNull();
  });

  it("switches to a free plan only when usage fits its limits", async () => {
    for (let i = 0; i < 3; i++) await addMember(org, (await createUser()).id, "sales_executive");
    const err = await pgError(() => svc("select * from public.choose_free_plan($1, $2, $3, 'monthly')", [org, owner, starter]));
    expect(err?.message).toMatch(/Starter plan allows 3/);
    await admin(`update public.organization_members set status = 'disabled' where organization_id = $1 and role = 'sales_executive'`, [org]);
    await svc("select * from public.choose_free_plan($1, $2, $3, 'monthly')", [org, owner, starter]);
    expect(await sub()).toMatchObject({ status: "active", plan_id: starter });
    expect(await pgError(() => svc("select * from public.choose_free_plan($1, $2, $3, 'monthly')", [org, owner, paid]))).toMatchObject({ message: expect.stringMatching(/needs a payment/) });
  });

  it("moves to a paid plan only when Razorpay confirms, and tracks failures", async () => {
    const subId = `sub_${randomUUID().slice(0, 12)}`;
    await svc("select * from public.start_paid_plan($1, $2, 'yearly', $3, 'https://rzp.io/i/x')", [org, paid, subId]);
    expect(await sub()).toMatchObject({ plan_id: starter, pending_plan_id: paid });
    const [{ apply_subscription_event: orgId }] = await svc<{ apply_subscription_event: string }>("select public.apply_subscription_event($1, 'subscription.activated', now(), now() + interval '1 year')", [subId]);
    expect(orgId).toBe(org);
    expect(await sub()).toMatchObject({ status: "active", plan_id: paid, pending_plan_id: null, billing_cycle: "yearly" });
    await svc("select public.apply_subscription_event($1, 'subscription.pending', null, null)", [subId]);
    expect((await sub()).status).toBe("past_due");
    expect(await liveNow()).toBe(true);
    await svc("select public.apply_subscription_event($1, 'subscription.halted', null, null)", [subId]);
    expect((await sub()).status).toBe("expired");
    expect(await liveNow()).toBe(false);
    await svc("select public.apply_subscription_event($1, 'subscription.resumed', null, null)", [subId]);
    expect((await sub()).status).toBe("active");
    const notes = await admin(`select 1 from public.notifications where organization_id = $1 and user_id = $2 and type = 'billing'`, [org, owner]);
    expect(notes.length).toBe(4);
    const [{ apply_subscription_event: unknown }] = await svc<{ apply_subscription_event: string | null }>("select public.apply_subscription_event('sub_nope', 'subscription.activated', null, null)");
    expect(unknown).toBeNull();
  });

  it("expires ended trials and turns plan features off", async () => {
    const other = await createOrg((await createUser()).id, "Trial Co");
    await admin(`update public.organization_subscriptions set trial_ends_at = now() - interval '1 minute' where organization_id = $1`, [other]);
    await svc("select public.expire_trials()");
    const [row] = await admin<{ status: string }>(`select status from public.organization_subscriptions where organization_id = $1`, [other]);
    expect(row.status).toBe("expired");
    const [{ org_has_feature: f }] = await admin<{ org_has_feature: boolean }>(`select public.org_has_feature($1, 'customer_portal')`, [other]);
    expect(f).toBe(false);
  });

  it("keeps platform functions and plan editing to platform admins", async () => {
    expect((await pgError(() => asUser(owner, (q) => q("select public.platform_stats()"))))?.code).toBe("42501");
    const [{ platform_stats: s }] = await svc<{ platform_stats: Record<string, unknown> }>("select public.platform_stats()");
    expect(Number(s.organizations)).toBeGreaterThan(0);
    expect(s).toHaveProperty("mrr");
    const changed = await asUser(owner, (q) => q(`update public.subscription_plans set price_monthly = 1 where id = $1 returning id`, [paid]));
    expect(changed).toEqual([]);
    const ok = await asUser(platformAdmin, (q) => q(`update public.subscription_plans set price_monthly = 1499 where id = $1 returning id`, [paid]));
    expect(ok).toHaveLength(1);
    const orgs = await asUser(platformAdmin, (q) => q<{ id: string }>(`select id from public.organizations where id = $1`, [org]));
    expect(orgs).toHaveLength(1);
  });
});
