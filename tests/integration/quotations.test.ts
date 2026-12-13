/** Quotation storage: numbering, versions, locking, status rules and plan limits. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, asUser, closePool, createOrg, createUser, hasTestDb, pgError } from "../support/db";

const d = hasTestDb ? describe : describe.skip;
let owner: string, org: string, customer: string;

const totals = { subtotal: "1000", discount_total: "0", charges_total: "0", taxable_total: "1000", cgst_total: "90", sgst_total: "90", igst_total: "0", tax_total: "180", round_off: "0", grand_total: "1180", cost_total: "600", gross_profit: "400", margin_percent: "40", effective_discount_percent: "0" };
const item = { position: 0, name: "Wardrobe", unit: "nos", quantity: "1", list_price: "1000", unit_price: "1000", cost_price: "600", taxable_amount: "1000", tax_rate: "18", cgst_amount: "90", sgst_amount: "90", igst_amount: "0", tax_amount: "180", line_total: "1180" };
const payload = (o: Record<string, unknown> = {}) => ({ title: "Bedroom", customer_id: customer, owner_id: owner, quote_date: "2026-12-10", valid_until: "2026-12-25", totals, items: [item], charges: [], ...o });

type Saved = { id: string; number: string; lock_version: number; version: number; status: string };
const save = (p: Record<string, unknown>, orgId = org) =>
  asUser(null, async (q) => (await q<Saved>("select * from public.save_quotation($1, $2, $3)", [orgId, owner, JSON.stringify(p)]))[0], { role: "service_role", commit: true });
const transition = (id: string, to: string, reason: string | null = null) =>
  asUser(null, (q) => q("select public.transition_quotation($1, $2, $3, $4, $5)", [org, id, owner, to, reason]), { role: "service_role", commit: true });

d("quotations", () => {
  beforeAll(async () => {
    owner = (await createUser()).id;
    org = await createOrg(owner, "Epsilon Kitchens");
    [{ id: customer }] = await admin<{ id: string }>(`insert into public.customers (organization_id, name, created_by) values ($1, 'Mehta', $2) returning id`, [org, owner]);
  });
  afterAll(closePool);

  it("numbers quotations in sequence using the financial year", async () => {
    const a = await save(payload());
    const b = await save(payload({ quote_date: "2027-04-02", valid_until: "2027-04-20" }));
    expect(a.number).toBe("QT/2026-27/0001");
    expect(b.number).toBe("QT/2027-28/0002");
    const items = await admin(`select name, line_total from public.quotation_items where quotation_id = $1`, [a.id]);
    expect(items).toEqual([{ name: "Wardrobe", line_total: "1180.00" }]);
  });

  it("follows a custom number format and skips numbers already taken", async () => {
    await admin(`update public.organization_settings set quotation_number_format = '{prefix}-{yyyy}{mm}-{seq}', quotation_prefix = 'EK', quotation_seq_padding = 3, allow_manual_numbering = true where organization_id = $1`, [org]);
    const manual = await save(payload({ manual_number: "EK-202612-003" }));
    expect(manual.number).toBe("EK-202612-003");
    const next = await save(payload());
    expect(next.number).toBe("EK-202612-004");
    expect(await pgError(() => save(payload({ manual_number: "EK-202612-003" })))).toMatchObject({ message: expect.stringMatching(/already used/) });
  });

  it("rejects a stale save and bumps the lock on each save", async () => {
    const q = await save(payload());
    const edited = await save(payload({ id: q.id, lock_version: q.lock_version, title: "Bedroom v2" }));
    expect(edited.lock_version).toBe(q.lock_version + 1);
    expect(await pgError(() => save(payload({ id: q.id, lock_version: q.lock_version })))).toMatchObject({ message: expect.stringMatching(/changed this quotation/) });
  });

  it("keeps what was sent as a version and starts a new draft version on edit", async () => {
    const q = await save(payload());
    await transition(q.id, "sent");
    const [{ lock_version }] = await admin<{ lock_version: number }>(`select lock_version from public.quotations where id = $1`, [q.id]);
    const edited = await save(payload({ id: q.id, lock_version, title: "Revised" }));
    expect(edited).toMatchObject({ version: 2, status: "draft" });
    const versions = await admin<{ version: number; title: string }>(`select version, snapshot->'quotation'->>'title' as title from public.quotation_versions where quotation_id = $1 order by version`, [q.id]);
    expect(versions).toEqual([{ version: 1, title: "Bedroom" }]);
  });

  it("refuses to edit finalized quotations and enforces status rules", async () => {
    const q = await save(payload());
    expect(await pgError(() => transition(q.id, "accepted"))).toMatchObject({ message: expect.stringMatching(/draft quotation cannot be marked as accepted/) });
    await transition(q.id, "sent");
    await transition(q.id, "accepted");
    const [{ lock_version }] = await admin<{ lock_version: number }>(`select lock_version from public.quotations where id = $1`, [q.id]);
    expect(await pgError(() => save(payload({ id: q.id, lock_version })))).toMatchObject({ message: expect.stringMatching(/accepted and can no longer be edited/) });
    expect(await pgError(() => transition(q.id, "cancelled"))).not.toBeNull();
  });

  it("cannot be called by signed-in users directly", async () => {
    const err = await pgError(() => asUser(owner, (q) => q("select * from public.save_quotation($1, $2, $3)", [org, owner, JSON.stringify(payload())])));
    expect(err?.code).toBe("42501");
  });

  it("stops at the plan's monthly quotation limit", async () => {
    const other = (await createUser()).id;
    const small = await createOrg(other, "Small Co");
    await admin(`update public.organization_subscriptions set plan_id = (select id from public.subscription_plans where code = 'starter') where organization_id = $1`, [small]);
    const [{ id: cust }] = await admin<{ id: string }>(`insert into public.customers (organization_id, name, created_by) values ($1, 'X', $2) returning id`, [small, other]);
    await admin(`insert into public.subscription_usage (organization_id, period_start, quotations_created) values ($1, date_trunc('month', now() at time zone 'Asia/Kolkata')::date, 50)`, [small]);
    const err = await pgError(() => asUser(null, (q) => q("select * from public.save_quotation($1, $2, $3)", [small, other, JSON.stringify(payload({ customer_id: cust, owner_id: other }))]), { role: "service_role" }));
    expect(err?.message).toMatch(/allows 50 quotations a month/);
  });

  it("pauses creating and sending once the trial or plan has ended, and resumes on a paid plan", async () => {
    const other = (await createUser()).id;
    const ended = await createOrg(other, "Ended Co");
    const [{ id: cust }] = await admin<{ id: string }>(`insert into public.customers (organization_id, name, created_by) values ($1, 'X', $2) returning id`, [ended, other]);
    const saveFor = (p: Record<string, unknown>) =>
      asUser(null, async (q) => (await q<Saved>("select * from public.save_quotation($1, $2, $3)", [ended, other, JSON.stringify(p)]))[0], { role: "service_role", commit: true });
    const send = (id: string) => asUser(null, (q) => q("select public.transition_quotation($1, $2, $3, 'sent', null)", [ended, id, other]), { role: "service_role", commit: true });
    const draft = await saveFor(payload({ customer_id: cust, owner_id: other }));

    await admin(`update public.organization_subscriptions set trial_ends_at = now() - interval '1 minute' where organization_id = $1`, [ended]);
    const createErr = await pgError(() => saveFor(payload({ customer_id: cust, owner_id: other })));
    expect(createErr).toMatchObject({ message: expect.stringMatching(/trial or plan has ended/) });
    expect((await pgError(() => send(draft.id)))?.message).toMatch(/trial or plan has ended/);
    // Editing an existing draft still works, so nothing is lost.
    await saveFor(payload({ id: draft.id, lock_version: draft.lock_version, customer_id: cust, owner_id: other, title: "Edited" }));

    await admin(`update public.organization_subscriptions set status = 'active', trial_ends_at = null where organization_id = $1`, [ended]);
    await send(draft.id);
    await saveFor(payload({ customer_id: cust, owner_id: other }));
  });
});
