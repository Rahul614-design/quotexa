import "server-only";
import type { BuilderCustomer, BuilderProduct } from "@/features/quotations/builder";
import { can } from "@/lib/permissions";
import type { Membership } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { listActiveMembers } from "@/server/services/members";

/** Everything the builder's pickers need, loaded with the user's own permissions. */
export async function loadBuilderData(membership: Membership) {
  const supabase = await createClient();
  const org = membership.organizationId;
  const canChooseOwner = can(membership.role, "quotations.view_all");
  const [customers, products, variants, settings, members] = await Promise.all([
    supabase.from("customers").select("id, name, company_name, state_code").eq("organization_id", org).is("deleted_at", null).eq("status", "active").order("name").limit(5000),
    supabase.from("products").select("id, name, sku, unit, selling_price, tax_rate, kind, is_optional, description").eq("organization_id", org).is("deleted_at", null).eq("is_active", true).order("name").limit(5000),
    supabase.from("product_variants").select("id, product_id, name, selling_price").eq("organization_id", org).is("deleted_at", null).eq("is_active", true).order("name").limit(10000),
    supabase.from("organization_settings").select("*").eq("organization_id", org).single(),
    canChooseOwner ? listActiveMembers(org) : Promise.resolve([]),
  ]);
  for (const r of [customers, products, variants, settings]) if (r.error) throw new Error(`Could not load quotation data: ${r.error.message}`);

  const byProduct = new Map<string, BuilderProduct["variants"]>();
  for (const v of variants.data ?? []) {
    const list = byProduct.get(v.product_id) ?? [];
    list.push({ id: v.id, name: v.name, price: v.selling_price === null ? null : String(v.selling_price) });
    byProduct.set(v.product_id, list);
  }
  return {
    customers: (customers.data ?? []).map<BuilderCustomer>((c) => ({ id: c.id, label: c.company_name ? `${c.company_name} (${c.name})` : c.name, stateCode: c.state_code })),
    products: (products.data ?? []).map<BuilderProduct>((p) => ({
      id: p.id, name: p.name, sku: p.sku, unit: p.unit, price: String(p.selling_price), taxRate: String(Number(p.tax_rate)), kind: p.kind,
      isOptional: p.is_optional, description: p.description, variants: byProduct.get(p.id) ?? [],
    })),
    settings: settings.data!,
    members: members.map((m) => ({ id: m.id, name: m.name })),
    canChooseOwner,
  };
}
