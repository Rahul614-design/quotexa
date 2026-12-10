import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/feedback/empty-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ApprovalRuleDialog, DeleteApprovalRule, type ApprovalRule } from "@/features/settings/rule-forms";
import { formatINR } from "@/lib/money";
import { ROLE_LABELS, type OrgRole } from "@/lib/permissions";
import { APPROVAL_CONDITIONS } from "@/lib/validation/rules";
import { requirePagePermission } from "@/server/auth/session";
import { createClient } from "@/server/db/server";

export const metadata: Metadata = { title: "Approval rules" };

export default async function ApprovalRulesPage() {
  const { membership } = await requirePagePermission("approval_rules.manage");
  const supabase = await createClient();
  const [{ data, error }, { data: enabled }] = await Promise.all([
    supabase.from("approval_rules").select("*").eq("organization_id", membership.organizationId).order("level").order("created_at"),
    supabase.rpc("org_has_feature", { p_org: membership.organizationId, p_feature: "approvals" }),
  ]);
  if (error) throw new Error(`Could not load rules: ${error.message}`);
  const rules = (data ?? []) as ApprovalRule[];
  const label = Object.fromEntries(APPROVAL_CONDITIONS.map((c) => [c.value, c.label.replace(/ \((%|₹)\)$/, "")]));
  const value = (r: ApprovalRule) => (r.condition_type === "grand_total_above" ? formatINR(r.threshold) : `${Number(r.threshold)}%`);
  return (
    <>
      <PageHeader title="Approval rules" description="Quotations that meet any active rule need approval before they can be sent." actions={enabled === true && <ApprovalRuleDialog />} />
      {enabled !== true && <Alert className="mb-6">Approval workflows are part of the Professional and Business plans.</Alert>}
      {rules.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No approval rules" description="Example: total discount above 10% needs a manager; above 20% needs an admin; margin below 15% needs the owner." />
      ) : (
        <Card>
          <Table>
            <THead><TR><TH>Rule</TH><TH>Condition</TH><TH className="hidden md:table-cell">Approved by</TH><TH /></TR></THead>
            <TBody>
              {rules.map((r) => (
                <TR key={r.id}>
                  <TD><p className="font-medium">{r.name}</p>{!r.is_active && <Badge>Off</Badge>}</TD>
                  <TD>{label[r.condition_type]} {value(r)}</TD>
                  <TD className="hidden md:table-cell">{ROLE_LABELS[r.approver_role as OrgRole]}{r.approver_role !== "owner" ? " or above" : ""} · level {r.level}{r.mode === "parallel" ? " (same time)" : ""}</TD>
                  <TD><div className="flex justify-end gap-1">{enabled === true && <ApprovalRuleDialog rule={r} />}<DeleteApprovalRule id={r.id} /></div></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}
