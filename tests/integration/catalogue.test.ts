/** Catalogue and customer data rules enforced by the database itself. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, admin, asUser, closePool, createOrg, createUser, hasTestDb, pgError } from "../support/db";

const d = hasTestDb ? describe : describe.skip;
let owner: string, sales: string, other: string, orgA: string, orgB: string;

d("catalogue and customers", () => {
  beforeAll(async () => {
    const [o, s, x] = await Promise.all([createUser(), createUser(), createUser()]);
    owner = o.id; sales = s.id; other = x.id;
    orgA = await createOrg(owner, "Gamma Furniture");
    orgB = await createOrg(other, "Delta Solar");
    await addMember(orgA, sales, "sales_executive");
  });
  afterAll(closePool);

  const insertProduct = (user: string, org: string, sku: string | null, extra = "") =>
    asUser(user, (q) => q(`insert into public.products (organization_id, name, sku, selling_price${extra ? ", category_id" : ""}) values ($1, 'Item', $2, 100${extra ? ", $3" : ""}) returning id`, extra ? [org, sku, extra] : [org, sku]), { commit: true });

  it("keeps SKUs unique per organization, ignoring case, but allows the same SKU elsewhere", async () => {
    await insertProduct(owner, orgA, "CAB-01");
    expect((await pgError(() => insertProduct(owner, orgA, "cab-01")))?.code).toBe("23505");
    await expect(insertProduct(other, orgB, "CAB-01")).resolves.toBeTruthy();
  });

  it("rejects negative prices and GST above 100%", async () => {
    expect((await pgError(() => asUser(owner, (q) => q(`insert into public.products (organization_id, name, selling_price) values ($1, 'X', -1)`, [orgA]))))?.code).toBe("23514");
    expect((await pgError(() => asUser(owner, (q) => q(`insert into public.products (organization_id, name, selling_price, tax_rate) values ($1, 'X', 1, 120)`, [orgA]))))?.code).toBe("23514");
  });

  it("cannot file a product under another organization's category or add variants to its products", async () => {
    const [cat] = await asUser(other, (q) => q<{ id: string }>(`insert into public.product_categories (organization_id, name) values ($1, 'Panels') returning id`, [orgB]), { commit: true });
    expect(await pgError(() => insertProduct(owner, orgA, null, cat.id))).not.toBeNull();
    const [prodB] = await admin<{ id: string }>(`select id from public.products where organization_id = $1 limit 1`, [orgB]);
    expect(await pgError(() => asUser(owner, (q) => q(`insert into public.product_variants (organization_id, product_id, name) values ($1, $2, 'Big')`, [orgA, prodB.id])))).not.toBeNull();
  });

  it("lets sales executives read the catalogue but not change prices", async () => {
    const rows = await asUser(sales, (q) => q(`select id from public.products where organization_id = $1`, [orgA]));
    expect(rows.length).toBeGreaterThan(0);
    const updated = await asUser(sales, (q) => q(`update public.products set selling_price = 1 where organization_id = $1 returning id`, [orgA]));
    expect(updated).toHaveLength(0);
  });

  it("stops a sales executive creating a customer for someone else", async () => {
    expect(await pgError(() => asUser(sales, (q) => q(`insert into public.customers (organization_id, name, assigned_to, created_by) values ($1, 'X', $2, $3)`, [orgA, owner, sales])))).not.toBeNull();
  });

  it("assigns a sales executive's new customer to them and hides the owner's other customers", async () => {
    await asUser(owner, (q) => q(`insert into public.customers (organization_id, name, created_by) values ($1, 'Owner Lead', $2)`, [orgA, owner]), { commit: true });
    await asUser(sales, (q) => q(`insert into public.customers (organization_id, name, assigned_to, created_by) values ($1, 'My Lead', $2, $2)`, [orgA, sales]), { commit: true });
    const seen = await asUser(sales, (q) => q<{ name: string }>(`select name from public.customers where organization_id = $1`, [orgA]));
    expect(seen.map((r) => r.name)).toEqual(["My Lead"]);
  });
});
