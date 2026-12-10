import "server-only";
import { can, type OrgRole } from "@/lib/permissions";
import { createAdminClient } from "@/server/db/admin";
import { createClient } from "@/server/db/server";

type Num = string | number;
export type SalesReport = {
  summary: Record<"created_count" | "created_value" | "accepted_count" | "accepted_value" | "gross_profit" | "cost_total" | "taxable_value" | "cohort_accepted" | "cohort_rejected" | "cohort_expired" | "cohort_open" | "discount_total" | "subtotal" | "collected" | "outstanding", Num>;
  monthly: { month: string; created_count: Num; created_value: Num; accepted_value: Num; collected: Num }[];
  by_customer: { id: string; name: string; count: Num; value: Num; paid: Num; profit: Num }[];
  by_product: { id: string | null; name: string; quantity: Num; revenue: Num; cost: Num; profit: Num }[];
  by_owner: { id: string; name: string; created_count: Num; created_value: Num; accepted_count: Num; accepted_value: Num; cohort_accepted: Num; cohort_closed: Num; avg_discount: Num; profit: Num }[];
  discount_bands: { band: string; count: Num; value: Num }[];
  pending: { id: string; number: string; title: string; customer: string; status: string; grand_total: Num; valid_until: string; owner: string | null }[];
  expired: { id: string; number: string; title: string; customer: string; grand_total: Num; valid_until: string; owner: string | null }[];
  outstanding: { id: string; number: string; customer: string; customer_id: string; grand_total: Num; paid: Num; balance: Num; accepted_on: string; owner: string | null }[];
};

/**
 * Loads the sales report. The database function runs with the server role, so
 * the scope is decided here: people without reports.view_all only ever get
 * their own quotations, whatever owner they ask for.
 */
export async function loadSalesReport(ctx: { user: { id: string }; membership: { organizationId: string; role: OrgRole } }, from: string, to: string, owner?: string | null) {
  const viewAll = can(ctx.membership.role, "reports.view_all");
  const scopedOwner = viewAll ? (owner && /^[0-9a-f-]{36}$/.test(owner) ? owner : null) : ctx.user.id;
  const [{ data, error }, feature] = await Promise.all([
    createAdminClient().rpc("sales_report", { p_org: ctx.membership.organizationId, p_from: from, p_to: to, p_owner: scopedOwner }),
    (await createClient()).rpc("org_has_feature", { p_org: ctx.membership.organizationId, p_feature: "advanced_analytics" }),
  ]);
  if (error) throw new Error(`Could not load the report: ${error.message}`);
  return { report: data as SalesReport, viewAll, owner: scopedOwner, advanced: feature.data === true };
}

export const conversionRate = (accepted: Num, closed: Num) => (Number(closed) > 0 ? (Number(accepted) * 100) / Number(closed) : null);

/** CSV with a UTF-8 BOM so Excel opens rupee amounts and Indian names correctly. */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    let s = v === null || v === undefined ? "" : String(v);
    // Stop spreadsheet formula injection from customer-entered text.
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
