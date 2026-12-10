import type { Metadata } from "next";
import { Percent } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { DeletePricingRule, PricingRuleDialog, type PricingRule } from "@/features/settings/rule-forms";
import { formatDate } from "@/lib/dates";
import { formatINR, formatQty } from "@/lib/money";
import { requirePagePermission } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { categoryOptions } from "@/server/services/catalogue";

export const metadata: Metadata = { title: "Pricing rules" };

export default async function PricingRulesPage() {
  const { membership } = await requirePagePermission("pricing_rules.manage");
  const org = membership.organizationId;
  const supabase = await createClient();
  const [{ data, error }, { data: enabled }, cats, products, customers] = await Promise.all([
    supabase.from("pricing_rules").select("*").eq("organization_id", org).order("priority").order("created_at"),
    supabase.rpc("org_has_feature", { p_org: org, p_feature: "advanced_pricing" }),
    categoryOptions(org),
    supabase.from("products").select("id, name").eq("organization_id", org).is("deleted_at", null).order("name").limit(5000),
    supabase.from("customers").select("id, name, company_name").eq("organization_id", org).is("deleted_at", null).order("name").limit(5000),
  ]);
  if (error) throw new Error(`Could not load rules: ${error.message}`);
  const rules = (data ?? []) as PricingRule[];
  const opts = {
    categories: cats.options,
    products: (products.data ?? []).map((p) => ({ id: p.id, label: p.name })),
    customers: (customers.data ?? []).map((c) => ({ id: c.id, label: c.company_name || c.name })),
  };
  const nameOf = (r: PricingRule) =>
    r.scope === "all" ? "All products" : r.scope === "category" ? opts.categories.find((c) => c.id === r.category_id)?.label : r.scope === "product" ? opts.products.find((c) => c.id === r.product_id)?.label : opts.customers.find((c) => c.id === r.customer_id)?.label;
  return (
    <>
      <PageHeader title="Pricing rules" description="Automatic discounts such as quantity breaks, customer discounts and category offers." actions={enabled === true && <PricingRuleDialog {...opts} />} />
      {enabled !== true && <Alert className="mb-6">Pricing rules are part of the Professional and Business plans.</Alert>}
      {rules.length === 0 ? (
        <EmptyState icon={Percent} title="No pricing rules" description="Example: 5% off for 10 or more units; 10% off for 50 or more; 3% for a loyal customer." />
      ) : (
        <Card>
          <Table>
            <THead><TR><TH>Rule</TH><TH>Discount</TH><TH className="hidden md:table-cell">Applies to</TH><TH className="hidden lg:table-cell">Dates</TH><TH /></TR></THead>
            <TBody>
              {rules.map((r) => (
                <TR key={r.id}>
                  <TD><p className="font-medium">{r.name}</p><div className="flex gap-1">{!r.is_active && <Badge>Off</Badge>}{r.stackable && <Badge tone="info">Combines</Badge>}</div></TD>
                  <TD>{r.discount_type === "percent" ? `${Number(r.discount_value)}%` : `${formatINR(r.discount_value)}/unit`}{r.min_quantity ? ` from ${formatQty(r.min_quantity)} units` : ""}</TD>
                  <TD className="hidden md:table-cell">{nameOf(r) ?? "Removed item"}</TD>
                  <TD className="hidden text-xs text-ink-muted lg:table-cell">{r.starts_at || r.ends_at ? `${r.starts_at ? formatDate(r.starts_at) : "Any time"} to ${r.ends_at ? formatDate(r.ends_at) : "no end"}` : "Always"}</TD>
                  <TD><div className="flex justify-end gap-1">{enabled === true && <PricingRuleDialog rule={r} {...opts} />}<DeletePricingRule id={r.id} /></div></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}
