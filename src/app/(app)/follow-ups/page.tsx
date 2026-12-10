import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { FilterSelect } from "@/components/data-table/filters";
import { Pagination, parsePage } from "@/components/data-table/pagination";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { CompleteFollowUp, NewFollowUp } from "@/features/follow-ups/follow-up-ui";
import { formatDateTime, nowIso, tomorrowAt } from "@/lib/dates";
import { can } from "@/lib/permissions";
import { FOLLOW_UP_TYPES } from "@/lib/validation/follow-up";
import { requireOrg } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { listActiveMembers } from "@/server/services/members";

export const metadata: Metadata = { title: "Follow-ups" };
const PAGE_SIZE = 25;
type SP = { view?: string; who?: string; page?: string };

export default async function FollowUpsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { user, membership } = await requireOrg();
  const sp = await searchParams;
  const page = parsePage(sp.page);
  const org = membership.organizationId;
  const supabase = await createClient();
  const viewAll = can(membership.role, "customers.view_all");
  const view = ["overdue", "done", "cancelled", "all"].includes(sp.view ?? "") ? sp.view! : "pending";
  const now = nowIso();

  let query = supabase
    .from("follow_ups")
    .select("id, type, due_at, notes, status, outcome, completed_at, assigned_to, quotation:quotations(id, number), customer:customers(id, name, company_name)", { count: "exact" })
    .eq("organization_id", org);
  if (view === "pending") query = query.eq("status", "pending");
  if (view === "overdue") query = query.eq("status", "pending").lt("due_at", now);
  if (view === "done" || view === "cancelled") query = query.eq("status", view);
  if (sp.who === "me" || !viewAll) query = query.eq("assigned_to", user.id);
  else if (sp.who && /^[0-9a-f-]{36}$/.test(sp.who)) query = query.eq("assigned_to", sp.who);
  query = view === "done" || view === "cancelled" ? query.order("completed_at", { ascending: false, nullsFirst: false }) : query.order("due_at");

  const [{ data, count, error }, members, customers] = await Promise.all([
    query.range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    listActiveMembers(org),
    supabase.from("customers").select("id, name, company_name").eq("organization_id", org).is("deleted_at", null).order("name").limit(2000),
  ]);
  if (error) throw new Error(`Could not load follow-ups: ${error.message}`);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const typeLabel = Object.fromEntries(FOLLOW_UP_TYPES.map((t) => [t.value, t.label]));
  const defaultDue = tomorrowAt();

  return (
    <>
      <PageHeader
        title="Follow-ups"
        description="Calls, visits and reminders, so no quotation goes cold."
        actions={<NewFollowUp customers={(customers.data ?? []).map((c) => ({ id: c.id, label: c.company_name || c.name }))} members={viewAll ? members.map((m) => ({ id: m.id, label: m.name })) : undefined} defaultDue={defaultDue} label="New follow-up" />}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <FilterSelect name="view" label="Show" allLabel="Pending" options={[{ value: "overdue", label: "Overdue" }, { value: "done", label: "Done" }, { value: "cancelled", label: "Cancelled" }, { value: "all", label: "Everything" }]} />
        {viewAll && <FilterSelect name="who" label="Assigned" allLabel="Everyone" options={[{ value: "me", label: "Me" }, ...members.map((m) => ({ value: m.id, label: m.name }))]} />}
      </div>
      {(data ?? []).length === 0 ? (
        <EmptyState icon={CalendarClock} title={view === "pending" ? "Nothing pending" : "Nothing here"} description="Schedule follow-ups from a quotation, a customer, or with the button above." />
      ) : (
        <Card>
          <Table>
            <THead><TR><TH>When</TH><TH>About</TH><TH className="hidden md:table-cell">Notes</TH>{viewAll && <TH className="hidden lg:table-cell">Assigned</TH>}<TH /></TR></THead>
            <TBody>
              {data!.map((f) => {
                const q = f.quotation as unknown as { id: string; number: string } | null;
                const c = f.customer as unknown as { id: string; name: string; company_name: string | null } | null;
                const overdue = f.status === "pending" && f.due_at < now;
                return (
                  <TR key={f.id}>
                    <TD>
                      <p className={overdue ? "font-medium text-red-700" : ""}>{formatDateTime(f.due_at)}</p>
                      <p className="text-xs text-ink-muted">{typeLabel[f.type] ?? f.type}{overdue ? " · overdue" : ""}</p>
                    </TD>
                    <TD>
                      {c && <Link href={`/customers/${c.id}`} className="font-medium hover:text-brand-600">{c.company_name || c.name}</Link>}
                      {q && <p className="text-xs"><Link href={`/quotations/${q.id}`} className="text-brand-600 hover:underline">{q.number}</Link></p>}
                    </TD>
                    <TD className="hidden max-w-xs md:table-cell"><p className="line-clamp-2 text-sm text-ink-muted">{f.status === "pending" ? f.notes : f.outcome ?? f.notes}</p></TD>
                    {viewAll && <TD className="hidden lg:table-cell">{names.get(f.assigned_to) ?? "Former member"}</TD>}
                    <TD className="text-right">{f.status === "pending" ? <CompleteFollowUp id={f.id} /> : <Badge tone={f.status === "done" ? "success" : "neutral"}>{f.status === "done" ? "Done" : "Cancelled"}</Badge>}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/follow-ups" params={sp as Record<string, string | undefined>} />
        </Card>
      )}
    </>
  );
}
