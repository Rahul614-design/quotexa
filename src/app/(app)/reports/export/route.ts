import { NextResponse, type NextRequest } from "next/server";
import { resolveRange } from "@/lib/dates";
import { getActiveMembership, getUser } from "@/server/auth/session";
import { conversionRate, loadSalesReport, toCsv } from "@/server/services/reports";

export const runtime = "nodejs";

const SECTIONS = ["monthly", "customers", "products", "salespeople", "pending", "expired", "outstanding"] as const;

/** CSV download of one report section, with the same date range and scope as the page. */
export async function GET(request: NextRequest) {
  const user = await getUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/reports", request.url));
  const membership = await getActiveMembership();
  if (!membership) return new NextResponse("Not found", { status: 404 });
  const sp = request.nextUrl.searchParams;
  const section = sp.get("section") as (typeof SECTIONS)[number];
  if (!SECTIONS.includes(section)) return new NextResponse("Unknown report", { status: 400 });
  const range = resolveRange(sp.get("range") ?? undefined, sp.get("from") ?? undefined, sp.get("to") ?? undefined);
  const { report: r, advanced } = await loadSalesReport({ user, membership }, range.from, range.to, sp.get("owner"));
  if (!advanced && (section === "products" || section === "salespeople")) return new NextResponse("This report needs the Business plan.", { status: 403 });

  let csv: string;
  switch (section) {
    case "monthly":
      csv = toCsv(["Month", "Quotations created", "Value quoted", "Value accepted", "Payments received"], r.monthly.map((m) => [m.month, m.created_count, m.created_value, m.accepted_value, m.collected]));
      break;
    case "customers":
      csv = toCsv(["Customer", "Accepted quotations", "Accepted value", "Received", ...(advanced ? ["Gross profit"] : [])], r.by_customer.map((c) => [c.name, c.count, c.value, c.paid, ...(advanced ? [c.profit] : [])]));
      break;
    case "products":
      csv = toCsv(["Product", "Quantity", "Revenue (ex GST)", "Cost", "Gross profit"], r.by_product.map((p) => [p.name, p.quantity, p.revenue, p.cost, p.profit]));
      break;
    case "salespeople":
      csv = toCsv(["Salesperson", "Created", "Value quoted", "Accepted", "Value accepted", "Conversion %", "Average discount %", "Gross profit"], r.by_owner.map((o) => [o.name, o.created_count, o.created_value, o.accepted_count, o.accepted_value, conversionRate(o.cohort_accepted, o.cohort_closed)?.toFixed(1) ?? "", o.avg_discount, o.profit]));
      break;
    case "pending":
      csv = toCsv(["Number", "Title", "Customer", "Status", "Total", "Valid until", "Owner"], r.pending.map((q) => [q.number, q.title, q.customer, q.status, q.grand_total, q.valid_until, q.owner]));
      break;
    case "expired":
      csv = toCsv(["Number", "Title", "Customer", "Total", "Valid until", "Owner"], r.expired.map((q) => [q.number, q.title, q.customer, q.grand_total, q.valid_until, q.owner]));
      break;
    case "outstanding":
      csv = toCsv(["Number", "Customer", "Total", "Received", "Balance", "Accepted on", "Owner"], r.outstanding.map((q) => [q.number, q.customer, q.grand_total, q.paid, q.balance, q.accepted_on, q.owner]));
      break;
  }
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="quotexa-${section}-${range.from}-to-${range.to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
