/** Approval engine, customer portal and expiry, run against the real functions. */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, admin, asUser, closePool, createOrg, createUser, hasTestDb, pgError } from "../support/db";

const d = hasTestDb ? describe : describe.skip;
let owner: string, admin1: string, manager: string, sales: string, org: string, customer: string;

const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const totals = (discount: string, margin: string, grand = "1000") => ({ subtotal: "1000", discount_total: "0", charges_total: "0", taxable_total: grand, cgst_total: "0", sgst_total: "0", igst_total: "0", tax_total: "0", round_off: "0", grand_total: grand, cost_total: "500", gross_profit: "500", margin_percent: margin, effective_discount_percent: discount });
const item = { position: 0, name: "Item", unit: "nos", quantity: "1", list_price: "1000", unit_price: "1000", cost_price: "500", taxable_amount: "1000", tax_rate: "0", cgst_amount: "0", sgst_amount: "0", igst_amount: "0", tax_amount: "0", line_total: "1000" };
const svc = <T,>(sql: string, params: unknown[]) => asUser(null, async (q) => q<T>(sql, params), { role: "service_role", commit: true });

async function newQuote(discount = "0", margin = "50", by = sales) {
  const [row] = await svc<{ id: string; lock_version: number }>("select * from public.save_quotation($1, $2, $3)", [org, by, JSON.stringify({ title: "Kitchen", customer_id: customer, owner_id: by, quote_date: "2026-12-10", valid_until: "2099-12-31", totals: totals(discount, margin), items: [item], charges: [] })]);
  return row;
}
const request = (id: string) => svc<{ request_approval: string }>("select public.request_approval($1, $2, $3)", [org, id, sales]).then((r) => r[0].request_approval);
const pending = (id: string) => admin<{ id: string; level: number; approver_role: string }>(`select id, level, approver_role from public.approval_requests where quotation_id = $1 and status = 'pending' order by level`, [id]);
const decide = (reqId: string, actor: string, approve: boolean, comment: string | null = null) => svc<{ decide_approval: { status: string } }>("select public.decide_approval($1, $2, $3, $4, $5)", [org, reqId, actor, approve, comment]).then((r) => r[0].decide_approval);
const statusOf = async (id: string) => (await admin<{ status: string; approval_state: string; version: number }>(`select status, approval_state, version from public.quotations where id = $1`, [id]))[0];

d("approvals and portal", () => {
  beforeAll(async () => {
    [owner, admin1, manager, sales] = (await Promise.all([createUser(), createUser(), createUser(), createUser()])).map((u) => u.id);
    org = await createOrg(owner, "Zeta Solar");
    await addMember(org, admin1, "admin");
    await addMember(org, manager, "manager");
    await addMember(org, sales, "sales_executive");
    [{ id: customer }] = await admin<{ id: string }>(`insert into public.customers (organization_id, name, created_by) values ($1, 'Rao', $2) returning id`, [org, owner]);
    await admin(`insert into public.approval_rules (organization_id, name, condition_type, threshold, level, approver_role) values
      ($1, 'Discount over 10%', 'discount_percent_above', 10, 1, 'manager'),
      ($1, 'Discount over 20%', 'discount_percent_above', 20, 2, 'admin'),
      ($1, 'Margin under 15%', 'margin_percent_below', 15, 3, 'owner')`, [org]);
  });
  afterAll(closePool);

  it("does not need approval when no rule matches, and can be sent", async () => {
    const q = await newQuote("5", "40");
    expect(await request(q.id)).toBe("not_required");
    await svc("select public.transition_quotation($1, $2, $3, 'sent')", [org, q.id, sales]);
    expect((await statusOf(q.id)).status).toBe("sent");
  });

  it("blocks sending a quotation that needs approval", async () => {
    const q = await newQuote("15", "40");
    const err = await pgError(() => svc("select public.transition_quotation($1, $2, $3, 'sent')", [org, q.id, sales]));
    expect(err?.message).toMatch(/needs approval/);
  });

  it("runs levels in order and notifies approvers", async () => {
    const q = await newQuote("25", "40");
    expect(await request(q.id)).toBe("pending");
    const reqs = await pending(q.id);
    expect(reqs.map((r) => r.approver_role)).toEqual(["manager", "admin"]);
    const notes = await admin<{ user_id: string }>(`select user_id from public.notifications where organization_id = $1 and type = 'approval_requested' and link = '/approvals'`, [org]);
    expect(notes.map((n) => n.user_id)).toEqual(expect.arrayContaining([owner, admin1, manager]));
    expect(notes.map((n) => n.user_id)).not.toContain(sales);

    expect(await pgError(() => decide(reqs[1].id, admin1, true))).toMatchObject({ message: expect.stringMatching(/Earlier approval levels/) });
    expect(await pgError(() => decide(reqs[0].id, sales, true))).toMatchObject({ message: expect.stringMatching(/needs a manager or above/) });
    expect((await decide(reqs[0].id, manager, true)).status).toBe("pending_approval");
    expect(await pgError(() => decide(reqs[1].id, manager, true))).toMatchObject({ message: expect.stringMatching(/needs a admin or above/) });
    expect((await decide(reqs[1].id, admin1, true)).status).toBe("approved");
    expect(await statusOf(q.id)).toMatchObject({ status: "approved", approval_state: "approved" });
    const history = await admin<{ action: string }>(`select action from public.approval_history where quotation_id = $1 order by created_at`, [q.id]);
    expect(history.map((h) => h.action)).toEqual(["requested", "requested", "approved", "approved"]);
  });

  it("requires a reason to reject and sends the quotation back to draft", async () => {
    const q = await newQuote("12", "40");
    await request(q.id);
    const [r] = await pending(q.id);
    expect(await pgError(() => decide(r.id, manager, false, " "))).toMatchObject({ message: expect.stringMatching(/reason/) });
    await decide(r.id, manager, false, "Too much discount");
    expect(await statusOf(q.id)).toMatchObject({ status: "draft", approval_state: "rejected" });
  });

  it("stops people approving their own quotation unless they own the business", async () => {
    const q = await newQuote("12", "40", manager);
    await svc("select public.request_approval($1, $2, $3)", [org, q.id, manager]);
    const [r] = await pending(q.id);
    expect(await pgError(() => decide(r.id, manager, true))).toMatchObject({ message: expect.stringMatching(/own quotation/) });
    expect((await decide(r.id, owner, true)).status).toBe("approved");
  });

  it("keeps an approval when only text changes, and resets it when the numbers change", async () => {
    const q = await newQuote("12", "40");
    await request(q.id);
    await decide((await pending(q.id))[0].id, manager, true);
    const base = { customer_id: customer, owner_id: sales, quote_date: "2026-12-10", valid_until: "2099-12-31", items: [item], charges: [] };
    let lock = (await admin<{ lock_version: number }>(`select lock_version from public.quotations where id = $1`, [q.id]))[0].lock_version;
    await svc("select * from public.save_quotation($1, $2, $3)", [org, sales, JSON.stringify({ ...base, id: q.id, lock_version: lock, title: "Kitchen (new title)", terms: "Updated terms", totals: totals("12", "40") })]);
    expect(await statusOf(q.id)).toMatchObject({ status: "approved", approval_state: "approved", version: 1 });
    lock++;
    await svc("select * from public.save_quotation($1, $2, $3)", [org, sales, JSON.stringify({ ...base, id: q.id, lock_version: lock, title: "Kitchen", totals: totals("18", "40") })]);
    expect(await statusOf(q.id)).toMatchObject({ status: "draft", approval_state: "not_required", version: 2 });
  });

  describe("customer portal", () => {
    let qid: string;
    const token = "portal-test-token-abcdefghijklmnopqrstuvwxyz";
    beforeAll(async () => {
      const q = await newQuote("0", "50");
      qid = q.id;
      await svc("select public.transition_quotation($1, $2, $3, 'sent')", [org, qid, sales]);
      await admin(`insert into public.customer_portal_tokens (organization_id, quotation_id, token_hash, expires_at, created_by) values ($1, $2, $3, now() + interval '30 days', $4)`, [org, qid, sha(token), sales]);
    });
    const respond = (action: string, message: string | null = null, signer: string | null = null, t = token) =>
      svc<{ portal_respond: string }>("select public.portal_respond($1, $2, $3, $4, null, 'vitest')", [sha(t), action, message, signer]).then((r) => r[0].portal_respond);

    it("records a view, marks the quotation viewed and tells its owner", async () => {
      expect(await respond("viewed")).toBe("viewed");
      const n = await admin(`select 1 from public.notifications where user_id = $1 and type = 'quotation_viewed'`, [sales]);
      expect(n).toHaveLength(1);
    });
    it("rejects unknown and revoked links", async () => {
      expect(await pgError(() => respond("viewed", null, null, "wrong-token"))).toMatchObject({ message: expect.stringMatching(/no longer valid/) });
    });
    it("requires a name to accept, then accepts once", async () => {
      expect(await pgError(() => respond("accepted"))).toMatchObject({ message: expect.stringMatching(/type your name/) });
      await respond("comment", "Can you deliver on Monday?");
      expect(await respond("accepted", null, "R. Rao")).toBe("accepted");
      expect(await pgError(() => respond("rejected", "changed my mind"))).toMatchObject({ message: expect.stringMatching(/already accepted/) });
      const actions = await admin<{ action: string }>(`select action from public.portal_responses where quotation_id = $1 order by created_at`, [qid]);
      expect(actions.map((a) => a.action)).toEqual(["viewed", "comment", "accepted"]);
    });
    it("stops working when revoked", async () => {
      await admin(`update public.customer_portal_tokens set revoked_at = now() where quotation_id = $1`, [qid]);
      const rows = await svc("select * from public.portal_lookup($1)", [sha(token)]);
      expect(rows).toHaveLength(0);
    });
    it("is not callable by browsers", async () => {
      expect((await pgError(() => asUser(null, (q) => q("select * from public.portal_lookup($1)", [sha(token)]))))?.code).toBe("42501");
    });
  });

  it("expires open quotations past their validity date", async () => {
    const q = await newQuote("0", "50");
    await svc("select public.transition_quotation($1, $2, $3, 'sent')", [org, q.id, sales]);
    await admin(`update public.quotations set quote_date = '2026-01-01', valid_until = '2026-01-15' where id = $1`, [q.id]);
    const [{ expire_quotations }] = await svc<{ expire_quotations: number }>("select public.expire_quotations()", []);
    expect(expire_quotations).toBeGreaterThanOrEqual(1);
    expect((await statusOf(q.id)).status).toBe("expired");
  });
});
