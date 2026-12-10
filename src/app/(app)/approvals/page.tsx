import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ApprovalButtons } from "@/features/approvals/decision";
import { formatDateTime } from "@/lib/dates";
import { formatINR, formatPercent } from "@/lib/money";
import { ROLE_LABELS, type OrgRole } from "@/lib/permissions";
import { requirePagePermission } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { listActiveMembers } from "@/server/services/members";

export const metadata: Metadata = { title: "Approvals" };
const RANK: Record<string, number> = { owner: 4, admin: 3, manager: 2, sales_executive: 1 };

export default async function ApprovalsPage() {
  const { user, membership } = await requirePagePermission("quotations.approve");
  const org = membership.organizationId;
  const supabase = await createClient();
  const [{ data, error }, members] = await Promise.all([
    supabase
      .from("approval_requests")
      .select("id, level, approver_role, rule_snapshot, created_at, quotation:quotations(id, number, title, owner_id, grand_total, effective_discount_percent, margin_percent, status, customer:customers(name, company_name))")
      .eq("organization_id", org)
      .eq("status", "pending")
      .order("created_at"),
    listActiveMembers(org),
  ]);
  if (error) throw new Error(`Could not load approvals: ${error.message}`);
  const names = new Map(members.map((m) => [m.id, m.name]));
  const rows = (data ?? []).map((r) => ({ ...r, q: r.quotation as unknown as { id: string; number: string; title: string; owner_id: string; grand_total: string; effective_discount_percent: string; margin_percent: string | null; customer: { name: string; company_name: string | null } | null } }));
  // Lowest pending level per quotation, for sequential approvals.
  const minLevel = new Map<string, number>();
  for (const r of rows) minLevel.set(r.q.id, Math.min(minLevel.get(r.q.id) ?? 99, r.level));
  const myRank = RANK[membership.role];

  return (
    <>
      <PageHeader title="Approvals" description="Quotations waiting for a decision. You can act on those that need your role or below." />
      {rows.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="Nothing waiting" description="When a quotation breaks one of your approval rules, it appears here." />
      ) : (
        <Card>
          <Table>
            <THead><TR><TH>Quotation</TH><TH className="hidden md:table-cell">Rule</TH><TH className="hidden lg:table-cell text-right">Discount / margin</TH><TH className="text-right">Total</TH><TH /></TR></THead>
            <TBody>
              {rows.map((r) => {
                const snap = r.rule_snapshot as { name?: string; mode?: string };
                const waiting = snap.mode !== "parallel" && r.level > (minLevel.get(r.q.id) ?? r.level);
                const canAct = myRank >= RANK[r.approver_role] && !(r.q.owner_id === user.id && membership.role !== "owner");
                return (
                  <TR key={r.id}>
                    <TD>
                      <Link href={`/quotations/${r.q.id}`} className="font-medium hover:text-brand-600">{r.q.number}</Link>
                      <p className="text-xs text-ink-muted">{r.q.customer?.company_name || r.q.customer?.name} · by {names.get(r.q.owner_id) ?? "former member"} · {formatDateTime(r.created_at)}</p>
                    </TD>
                    <TD className="hidden md:table-cell"><p>{snap.name}</p><p className="text-xs text-ink-muted">Level {r.level} · {ROLE_LABELS[r.approver_role as OrgRole]} or above</p></TD>
                    <TD className="tabular hidden text-right lg:table-cell">{formatPercent(r.q.effective_discount_percent)} / {r.q.margin_percent === null ? "—" : formatPercent(r.q.margin_percent)}</TD>
                    <TD className="tabular text-right">{formatINR(r.q.grand_total)}</TD>
                    <TD className="text-right">
                      {waiting ? <Badge>Waiting for level {minLevel.get(r.q.id)}</Badge> : canAct ? <ApprovalButtons requestId={r.id} number={r.q.number} /> : <Badge>Needs {ROLE_LABELS[r.approver_role as OrgRole]}</Badge>}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}
