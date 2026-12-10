import type { Metadata } from "next";
import Link from "next/link";
import { FolderTree, Package, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { FilterSelect, SearchBox } from "@/components/data-table/filters";
import { Pagination, parsePage } from "@/components/data-table/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatINR, formatPercent } from "@/lib/money";
import { can } from "@/lib/permissions";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { ilikeTerm, orIlike } from "@/server/db/search";
import { categoryOptions } from "@/server/services/catalogue";

export const metadata: Metadata = { title: "Products" };
const PAGE_SIZE = 25;
type SP = { q?: string; category?: string; kind?: string; status?: string; page?: string };

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { membership } = await requireOrg();
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const manage = can(membership.role, "catalogue.manage");
  const supabase = await createClient();
  const { options, rows: catRows } = await categoryOptions(membership.organizationId);

  let query = supabase
    .from("products")
    .select("id, kind, name, sku, unit, selling_price, tax_rate, is_active, category_id, deleted_at, product_variants(count)", { count: "exact" })
    .eq("organization_id", membership.organizationId);
  if (sp.status === "archived") query = query.not("deleted_at", "is", null);
  else {
    query = query.is("deleted_at", null);
    if (sp.status === "active") query = query.eq("is_active", true);
    if (sp.status === "inactive") query = query.eq("is_active", false);
  }
  if (sp.kind && ["product", "service", "charge"].includes(sp.kind)) query = query.eq("kind", sp.kind);
  if (sp.category && /^[0-9a-f-]{36}$/.test(sp.category)) {
    const ids = [sp.category, ...catRows.filter((c) => c.parent_id === sp.category).map((c) => c.id)];
    query = query.in("category_id", ids);
  }
  const term = ilikeTerm(sp.q);
  if (term) query = query.or(orIlike(["name", "sku", "description"], term));
  const { data, count, error } = await query.order("name").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw new Error(`Could not load products: ${error.message}`);
  const catLabel = new Map(options.map((o) => [o.id, o.label]));
  const filtered = Boolean(term || sp.category || sp.kind || sp.status);

  return (
    <>
      <PageHeader
        title="Products and services"
        description="Your catalogue. Prices here are copied into quotations when you add them."
        actions={manage && (
          <>
            <Button asChild variant="secondary"><Link href="/products/categories"><FolderTree /> Categories</Link></Button>
            <Button asChild><Link href="/products/new"><Plus /> New product</Link></Button>
          </>
        )}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <SearchBox placeholder="Search name, SKU or description" className="w-full sm:w-72" />
        <FilterSelect name="category" label="Category" options={options.map((o) => ({ value: o.id, label: o.label }))} />
        <FilterSelect name="kind" label="Type" options={[{ value: "product", label: "Products" }, { value: "service", label: "Services" }, { value: "charge", label: "Charges" }]} />
        <FilterSelect name="status" label="Status" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "archived", label: "Archived" }]} />
      </div>
      {(data ?? []).length === 0 ? (
        <EmptyState icon={Package} title={filtered ? "No products match these filters" : "Your catalogue is empty"}
          description={filtered ? "Try a different search or clear the filters." : "Add the products and services you quote most often."}
          action={!filtered && manage && <Button asChild><Link href="/products/new"><Plus /> Add product</Link></Button>} />
      ) : (
        <Card>
          <Table>
            <THead><TR><TH>Name</TH><TH className="hidden md:table-cell">Category</TH><TH className="hidden sm:table-cell">Unit</TH><TH className="text-right">Price</TH><TH className="hidden sm:table-cell text-right">GST</TH><TH>Status</TH></TR></THead>
            <TBody>
              {data!.map((p) => {
                const variantCount = (p.product_variants as unknown as { count: number }[])?.[0]?.count ?? 0;
                return (
                  <TR key={p.id}>
                    <TD>
                      <Link href={`/products/${p.id}`} className="font-medium text-ink hover:text-brand-600">{p.name}</Link>
                      <p className="text-xs text-ink-muted">{[p.sku, p.kind !== "product" ? p.kind : null, variantCount ? `${variantCount} variant${variantCount === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")}</p>
                    </TD>
                    <TD className="hidden md:table-cell">{p.category_id ? catLabel.get(p.category_id) ?? "—" : "—"}</TD>
                    <TD className="hidden sm:table-cell">{p.unit}</TD>
                    <TD className="tabular text-right">{formatINR(p.selling_price)}</TD>
                    <TD className="tabular hidden text-right sm:table-cell">{formatPercent(p.tax_rate, 2)}</TD>
                    <TD>{p.deleted_at ? <Badge tone="danger">Archived</Badge> : p.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/products" params={sp as Record<string, string | undefined>} />
        </Card>
      )}
    </>
  );
}
