import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { FilterSelect, SearchBox } from "@/components/data-table/filters";
import { Pagination, parsePage } from "@/components/data-table/pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { can } from "@/lib/permissions";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { ilikeTerm, orIlike } from "@/server/db/search";
import { listActiveMembers } from "@/server/services/members";

export const metadata: Metadata = { title: "Customers" };
const PAGE_SIZE = 25;

type SP = { q?: string; status?: string; type?: string; assigned?: string; page?: string };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { membership } = await requireOrg();
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const supabase = await createClient();
  const viewAll = can(membership.role, "customers.view_all");

  let query = supabase
    .from("customers")
    .select("id, type, name, company_name, email, phone, gstin, status, assigned_to, deleted_at, created_at", { count: "exact" })
    .eq("organization_id", membership.organizationId);
  if (sp.status === "archived") query = query.not("deleted_at", "is", null);
  else {
    query = query.is("deleted_at", null);
    if (sp.status === "active" || sp.status === "inactive") query = query.eq("status", sp.status);
  }
  if (sp.type === "business" || sp.type === "individual") query = query.eq("type", sp.type);
  if (viewAll && sp.assigned === "none") query = query.is("assigned_to", null);
  else if (viewAll && sp.assigned && /^[0-9a-f-]{36}$/.test(sp.assigned)) query = query.eq("assigned_to", sp.assigned);
  const term = ilikeTerm(sp.q);
  if (term) query = query.or(orIlike(["name", "company_name", "email", "phone", "gstin"], term));

  const [{ data, count, error }, members] = await Promise.all([
    query.order("name").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    viewAll ? listActiveMembers(membership.organizationId) : Promise.resolve([]),
  ]);
  if (error) throw new Error(`Could not load customers: ${error.message}`);
  const memberName = new Map(members.map((m) => [m.id, m.name]));
  const filtered = Boolean(term || sp.status || sp.type || sp.assigned);

  return (
    <>
      <PageHeader
        title="Customers"
        description={viewAll ? "Everyone your business quotes for." : "Customers you created or are assigned to."}
        actions={<Button asChild><Link href="/customers/new"><Plus /> New customer</Link></Button>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <SearchBox placeholder="Search name, company, phone, email or GSTIN" className="w-full sm:w-80" />
        <FilterSelect name="status" label="Status" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "archived", label: "Archived" }]} />
        <FilterSelect name="type" label="Type" options={[{ value: "business", label: "Business" }, { value: "individual", label: "Individual" }]} />
        {viewAll && <FilterSelect name="assigned" label="Assigned" options={[{ value: "none", label: "Unassigned" }, ...members.map((m) => ({ value: m.id, label: m.name }))]} />}
      </div>

      {(data ?? []).length === 0 ? (
        <EmptyState
          icon={Users}
          title={filtered ? "No customers match these filters" : "No customers yet"}
          description={filtered ? "Try a different search or clear the filters." : "Add your first customer to start creating quotations for them."}
          action={!filtered && <Button asChild><Link href="/customers/new"><Plus /> Add customer</Link></Button>}
        />
      ) : (
        <Card>
          <Table>
            <THead><TR><TH>Customer</TH><TH className="hidden md:table-cell">Contact</TH><TH className="hidden lg:table-cell">GSTIN</TH>{viewAll && <TH className="hidden lg:table-cell">Assigned to</TH>}<TH>Status</TH></TR></THead>
            <TBody>
              {data!.map((c) => (
                <TR key={c.id}>
                  <TD>
                    <Link href={`/customers/${c.id}`} className="font-medium text-ink hover:text-brand-600">{c.company_name || c.name}</Link>
                    {c.company_name && <p className="text-xs text-ink-muted">{c.name}</p>}
                  </TD>
                  <TD className="hidden md:table-cell"><p>{c.phone ?? "—"}</p><p className="text-xs text-ink-muted">{c.email}</p></TD>
                  <TD className="hidden font-mono text-xs lg:table-cell">{c.gstin ?? "—"}</TD>
                  {viewAll && <TD className="hidden lg:table-cell">{c.assigned_to ? memberName.get(c.assigned_to) ?? "Former member" : <span className="text-ink-subtle">Unassigned</span>}</TD>}
                  <TD>{c.deleted_at ? <Badge tone="danger">Archived</Badge> : c.status === "active" ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/customers" params={sp as Record<string, string | undefined>} />
        </Card>
      )}
    </>
  );
}
