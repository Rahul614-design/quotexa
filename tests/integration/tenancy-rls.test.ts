/**
 * Security boundary tests for multi-tenancy, roles and invitations.
 * These run real SQL against the migrated schema with RLS active, as the
 * same database roles Supabase uses for browser requests.
 */
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, admin, asUser, closePool, createOrg, createUser, hasTestDb, pgError } from "../support/db";

const d = hasTestDb ? describe : describe.skip;

type U = { id: string; email: string };
let aOwner: U, aAdmin: U, aManager: U, aSales: U, aSales2: U, bOwner: U, outsider: U;
let orgA: string, orgB: string;

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

d("tenancy and RLS", () => {
  beforeAll(async () => {
    [aOwner, aAdmin, aManager, aSales, aSales2, bOwner, outsider] = await Promise.all([
      createUser({ name: "A Owner" }),
      createUser({ name: "A Admin" }),
      createUser({ name: "A Manager" }),
      createUser({ name: "A Sales" }),
      createUser({ name: "A Sales 2" }),
      createUser({ name: "B Owner" }),
      createUser({ name: "Outsider" }),
    ]);
    orgA = await createOrg(aOwner.id, "Alpha Interiors");
    orgB = await createOrg(bOwner.id, "Beta Kitchens");
    await addMember(orgA, aAdmin.id, "admin");
    await addMember(orgA, aManager.id, "manager");
    await addMember(orgA, aSales.id, "sales_executive");
    await addMember(orgA, aSales2.id, "sales_executive");
  });

  afterAll(closePool);

  describe("organization creation", () => {
    it("creates owner membership, settings and a trial subscription", async () => {
      const rows = await admin<{ role: string; status: string; plan: string; settings: number }>(
        `select m.role, s.status, p.code as plan,
                (select count(*)::int from public.organization_settings where organization_id = $1) as settings
         from public.organization_members m
         join public.organization_subscriptions s on s.organization_id = m.organization_id
         join public.subscription_plans p on p.id = s.plan_id
         where m.organization_id = $1`,
        [orgA],
      );
      const owner = rows.find((r) => r.role === "owner");
      expect(owner).toMatchObject({ status: "trialing", plan: "professional", settings: 1 });
    });

    it("refuses unverified email addresses", async () => {
      const u = await createUser({ verified: false });
      const err = await pgError(() => asUser(u.id, (q) => q("select public.create_organization('Nope Ltd')")));
      expect(err?.message).toMatch(/verify your email/i);
    });

    it("refuses anonymous callers", async () => {
      const err = await pgError(() => asUser(null, (q) => q("select public.create_organization('Anon Ltd')")));
      expect(err?.code).toBe("42501");
    });
  });

  describe("cross-organization isolation", () => {
    it("hides other organizations entirely", async () => {
      const rows = await asUser(bOwner.id, (q) => q("select id from public.organizations"));
      expect(rows.map((r) => r.id)).toEqual([orgB]);
    });

    it("hides other organizations' members, settings and subscriptions", async () => {
      await asUser(bOwner.id, async (q) => {
        expect(await q("select 1 from public.organization_members where organization_id = $1", [orgA])).toHaveLength(0);
        expect(await q("select 1 from public.organization_settings where organization_id = $1", [orgA])).toHaveLength(0);
        expect(await q("select 1 from public.organization_subscriptions where organization_id = $1", [orgA])).toHaveLength(0);
      });
    });

    it("cannot read another organization's customers", async () => {
      await admin(`insert into public.customers (organization_id, name, created_by) values ($1, 'Secret Customer', $2)`, [orgA, aOwner.id]);
      const rows = await asUser(bOwner.id, (q) => q("select name from public.customers"));
      expect(rows.map((r) => r.name)).not.toContain("Secret Customer");
    });

    it("cannot insert data into another organization", async () => {
      const err = await pgError(() =>
        asUser(bOwner.id, (q) =>
          q("insert into public.customers (organization_id, name, created_by) values ($1, 'Injected', $2)", [orgA, bOwner.id]),
        ),
      );
      expect(err?.message).toMatch(/row-level security/i);
    });

    it("cannot update another organization", async () => {
      const updated = await asUser(bOwner.id, (q) =>
        q("update public.organizations set name = 'Hacked' where id = $1 returning id", [orgA]),
      );
      expect(updated).toHaveLength(0);
    });

    it("cannot reference another organization's customer from its own rows", async () => {
      const [cust] = await admin<{ id: string }>(
        `insert into public.customers (organization_id, name, created_by) values ($1, 'A only', $2) returning id`,
        [orgA, aOwner.id],
      );
      const err = await pgError(() =>
        admin(
          `insert into public.follow_ups (organization_id, customer_id, assigned_to, due_at, created_by) values ($1, $2, $3, now(), $3)`,
          [orgB, cust.id, bOwner.id],
        ),
      );
      expect(err?.code).toBe("23503"); // foreign key violation, even for the server role
    });

    it("gives anonymous visitors nothing", async () => {
      await asUser(null, async (q) => {
        const err = await pgError(() => q("select * from public.organizations"));
        expect(err?.code).toBe("42501");
      });
    });

    it("blocks a non-member who knows the organization id", async () => {
      const rows = await asUser(outsider.id, (q) => q("select id from public.organizations where id = $1", [orgA]));
      expect(rows).toHaveLength(0);
    });
  });

  describe("role permissions", () => {
    it("lets sales executives see only their own or assigned customers", async () => {
      await admin(`insert into public.customers (organization_id, name, created_by) values ($1, 'Sales1 Lead', $2)`, [orgA, aSales.id]);
      await admin(`insert into public.customers (organization_id, name, created_by, assigned_to) values ($1, 'Assigned To Sales2', $2, $3)`, [orgA, aOwner.id, aSales2.id]);
      const s1 = (await asUser(aSales.id, (q) => q<{ name: string }>("select name from public.customers"))).map((r) => r.name);
      const s2 = (await asUser(aSales2.id, (q) => q<{ name: string }>("select name from public.customers"))).map((r) => r.name);
      const mgr = (await asUser(aManager.id, (q) => q<{ name: string }>("select name from public.customers"))).map((r) => r.name);
      expect(s1).toContain("Sales1 Lead");
      expect(s1).not.toContain("Assigned To Sales2");
      expect(s2).toEqual(["Assigned To Sales2"]);
      expect(mgr).toEqual(expect.arrayContaining(["Sales1 Lead", "Assigned To Sales2"]));
    });

    it("stops sales executives assigning customers to someone else", async () => {
      const err = await pgError(() =>
        asUser(aSales.id, (q) =>
          q("insert into public.customers (organization_id, name, created_by, assigned_to) values ($1, 'X', $2, $3)", [orgA, aSales.id, aSales2.id]),
        ),
      );
      expect(err?.message).toMatch(/row-level security/i);
    });

    it("lets managers but not sales executives edit the catalogue", async () => {
      await asUser(aManager.id, (q) =>
        q("insert into public.products (organization_id, name, selling_price) values ($1, 'Modular Kitchen Base Unit', 12000)", [orgA]),
      );
      const err = await pgError(() =>
        asUser(aSales.id, (q) => q("insert into public.products (organization_id, name, selling_price) values ($1, 'Cheap', 1)", [orgA])),
      );
      expect(err?.message).toMatch(/row-level security/i);
    });

    it("does not let managers change organization details", async () => {
      const rows = await asUser(aManager.id, (q) => q("update public.organizations set name = 'Mgr' where id = $1 returning id", [orgA]));
      expect(rows).toHaveLength(0);
    });

    it("does not let owners change server-controlled columns", async () => {
      const status = await pgError(() =>
        asUser(aOwner.id, (q) => q("update public.organizations set status = 'active' where id = $1", [orgA])),
      );
      expect(status?.code).toBe("42501");
      const seq = await pgError(() =>
        asUser(aOwner.id, (q) => q("update public.organization_settings set next_quotation_number = 1 where organization_id = $1", [orgA])),
      );
      expect(seq?.code).toBe("42501");
      const sub = await asUser(aOwner.id, (q) =>
        q("update public.organization_subscriptions set status = 'active' where organization_id = $1 returning id", [orgA]),
      );
      expect(sub).toHaveLength(0);
      const [s] = await admin<{ status: string }>("select status from public.organization_subscriptions where organization_id = $1", [orgA]);
      expect(s.status).toBe("trialing");
    });

    it("prevents members from writing quotations, payments or audit logs directly", async () => {
      for (const sql of [
        "insert into public.quotations (organization_id, number, title, customer_id, owner_id, valid_until) values ($1, 'X', 'X', gen_random_uuid(), gen_random_uuid(), current_date)",
        "insert into public.payments (organization_id, customer_id, amount, mode) values ($1, gen_random_uuid(), 1, 'cash')",
        "insert into public.activity_logs (organization_id, entity_type, action) values ($1, 'x', 'x')",
      ]) {
        const err = await pgError(() => asUser(aOwner.id, (q) => q(sql, [orgA])));
        expect(err?.code).toBe("42501");
      }
    });

    it("keeps the audit log append-only, even for the server", async () => {
      await admin("insert into public.activity_logs (organization_id, entity_type, action) values ($1, 'test', 'created')", [orgA]);
      const err = await pgError(() => admin("update public.activity_logs set action = 'tampered' where organization_id = $1", [orgA]));
      expect(err?.message).toMatch(/append-only/);
    });

    it("lets admins manage sales staff but not other admins", async () => {
      const [salesMember] = await admin<{ id: string }>("select id from public.organization_members where organization_id = $1 and user_id = $2", [orgA, aSales.id]);
      const [ownerMember] = await admin<{ id: string }>("select id from public.organization_members where organization_id = $1 and user_id = $2", [orgA, aOwner.id]);
      await asUser(aAdmin.id, (q) => q("select public.change_member_role($1, 'manager')", [salesMember.id]));
      expect((await pgError(() => asUser(aAdmin.id, (q) => q("select public.change_member_role($1, 'admin')", [salesMember.id]))))?.message).toMatch(/only the owner/i);
      expect((await pgError(() => asUser(aAdmin.id, (q) => q("select public.change_member_role($1, 'manager')", [ownerMember.id]))))?.message).toMatch(/owner/i);
      expect((await pgError(() => asUser(aSales.id, (q) => q("select public.change_member_role($1, 'admin')", [salesMember.id]))))?.code).toBe("42501");
      expect((await pgError(() => asUser(bOwner.id, (q) => q("select public.change_member_role($1, 'manager')", [salesMember.id]))))?.code).toBe("42501");
    });

    it("removes all access when a member is disabled", async () => {
      const temp = await createUser();
      await addMember(orgA, temp.id, "manager");
      const [m] = await admin<{ id: string }>("select id from public.organization_members where organization_id = $1 and user_id = $2", [orgA, temp.id]);
      await asUser(aOwner.id, (q) => q("select public.set_member_status($1, 'disabled')", [m.id]), { commit: true });
      const rows = await asUser(temp.id, (q) => q("select id from public.organizations"));
      expect(rows).toHaveLength(0);
    });

    it("removes all access when an organization is suspended", async () => {
      const u = await createUser();
      const org = await createOrg(u.id, "Suspended Co");
      await admin("update public.organizations set status = 'suspended' where id = $1", [org]);
      const rows = await asUser(u.id, (q) => q("select id from public.organizations where id = $1", [org]));
      expect(rows).toHaveLength(0);
    });
  });

  describe("invitations", () => {
    async function invite(by: U, email: string, role: string, opts: { expiresAt?: Date } = {}) {
      const token = randomBytes(32).toString("base64url");
      await asUser(
        by.id,
        (q) =>
          q(
            `insert into public.invitations (organization_id, email, role, token_hash, invited_by, expires_at)
             values ($1, $2, $3::public.org_role, $4, $5, coalesce($6, now() + interval '7 days'))`,
            [orgA, email, role, sha256(token), by.id, opts.expiresAt ?? null],
          ),
        { commit: true },
      );
      return token;
    }

    it("stops admins inviting admins and managers inviting anyone", async () => {
      expect((await pgError(() => invite(aAdmin, "newadmin@example.test", "admin")))?.message).toMatch(/row-level security/i);
      expect((await pgError(() => invite(aManager, "x@example.test", "sales_executive")))?.message).toMatch(/row-level security/i);
      expect((await pgError(() => invite(bOwner, "x2@example.test", "sales_executive")))?.message).toMatch(/row-level security/i);
    });

    it("never allows inviting a second owner", async () => {
      expect(await pgError(() => invite(aOwner, "owner2@example.test", "owner"))).not.toBeNull();
    });

    it("shows a preview to anyone with the token, and nothing without it", async () => {
      const token = await invite(aOwner, "preview@example.test", "manager");
      const [p] = await asUser(null, (q) => q<{ organization_name: string; state: string }>("select * from public.get_invitation_preview($1)", [token]));
      expect(p).toMatchObject({ organization_name: "Alpha Interiors", state: "pending" });
      const none = await asUser(null, (q) => q("select * from public.get_invitation_preview($1)", [randomBytes(32).toString("base64url")]));
      expect(none).toHaveLength(0);
    });

    it("only the invited email can accept, and only once", async () => {
      const invitee = await createUser({ email: "invitee@example.test" });
      const token = await invite(aOwner, "invitee@example.test", "sales_executive");
      expect((await pgError(() => asUser(outsider.id, (q) => q("select public.accept_invitation($1)", [token]))))?.message).toMatch(/different email/i);
      await asUser(invitee.id, (q) => q("select public.accept_invitation($1)", [token]), { commit: true });
      const [m] = await admin<{ role: string }>("select role from public.organization_members where organization_id = $1 and user_id = $2", [orgA, invitee.id]);
      expect(m.role).toBe("sales_executive");
      expect((await pgError(() => asUser(invitee.id, (q) => q("select public.accept_invitation($1)", [token]))))?.message).toMatch(/already been used/i);
    });

    it("rejects expired and revoked invitations", async () => {
      const u = await createUser({ email: "late@example.test" });
      const expired = await invite(aOwner, "late@example.test", "manager", { expiresAt: new Date(Date.now() - 1000) });
      expect((await pgError(() => asUser(u.id, (q) => q("select public.accept_invitation($1)", [expired]))))?.message).toMatch(/invalid or has expired/i);

      const u2 = await createUser({ email: "revoked@example.test" });
      const revoked = await invite(aOwner, "revoked@example.test", "manager");
      await asUser(aAdmin.id, (q) => q("update public.invitations set revoked_at = now() where token_hash = $1", [sha256(revoked)]), { commit: true });
      expect((await pgError(() => asUser(u2.id, (q) => q("select public.accept_invitation($1)", [revoked]))))?.message).toMatch(/invalid or has expired/i);
    });

    it("hides invitations from non-admins and other organizations", async () => {
      expect(await asUser(aSales2.id, (q) => q("select 1 from public.invitations"))).toHaveLength(0);
      expect(await asUser(bOwner.id, (q) => q("select 1 from public.invitations where organization_id = $1", [orgA]))).toHaveLength(0);
    });
  });

  describe("plan limits", () => {
    it("blocks new seats beyond the plan's user limit", async () => {
      const owner = await createUser();
      const org = await createOrg(owner.id, "Tiny Co");
      await admin(
        "update public.organization_subscriptions set plan_id = (select id from public.subscription_plans where code = 'starter') where organization_id = $1",
        [org],
      );
      // Starter allows 3 users: owner + 2 more.
      await addMember(org, (await createUser()).id, "manager");
      await addMember(org, (await createUser()).id, "sales_executive");
      const err = await pgError(async () => addMember(org, (await createUser()).id, "sales_executive"));
      expect(err?.message).toMatch(/plan allows 3 users/i);
    });
  });

  describe("platform administration", () => {
    it("is invisible to organization owners", async () => {
      await admin("insert into public.platform_admins (user_id) values ($1)", [outsider.id]);
      expect(await asUser(aOwner.id, (q) => q("select * from public.platform_admins"))).toHaveLength(0);
      const [r] = await asUser(aOwner.id, (q) => q<{ v: boolean }>("select public.is_platform_admin() as v"));
      expect(r.v).toBe(false);
    });

    it("lets platform admins see every organization", async () => {
      const rows = await asUser(outsider.id, (q) => q<{ id: string }>("select id from public.organizations"));
      expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining([orgA, orgB]));
    });

    it("does not let owners edit subscription plans", async () => {
      const rows = await asUser(aOwner.id, (q) => q("update public.subscription_plans set price_monthly = 0 returning id"));
      expect(rows).toHaveLength(0);
    });
  });

  describe("file storage", () => {
    it("keeps each organization's files private to its members", async () => {
      await admin("insert into storage.objects (bucket_id, name) values ('org-assets', $1)", [`${orgA}/logo/logo.png`]);
      expect(await asUser(aSales.id, (q) => q("select name from storage.objects where bucket_id = 'org-assets'"))).toHaveLength(1);
      expect(await asUser(bOwner.id, (q) => q("select name from storage.objects where bucket_id = 'org-assets'"))).toHaveLength(0);
    });

    it("only lets owners and admins upload a logo, into their own folder", async () => {
      const ins = (u: U, org: string) =>
        asUser(u.id, (q) => q("insert into storage.objects (bucket_id, name) values ('org-assets', $1)", [`${org}/logo/new.png`]));
      expect(await pgError(() => ins(aAdmin, orgA))).toBeNull();
      expect((await pgError(() => ins(aSales, orgA)))?.message).toMatch(/row-level security/i);
      expect((await pgError(() => ins(bOwner, orgA)))?.message).toMatch(/row-level security/i);
    });
  });

  it("has RLS switched on for every public table", async () => {
    const rows = await admin<{ relname: string }>(
      "select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity",
    );
    expect(rows).toEqual([]);
  });
});
