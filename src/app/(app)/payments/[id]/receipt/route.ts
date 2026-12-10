import { NextResponse, type NextRequest } from "next/server";
import { getActiveMembership, getUser } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { loadQuotationPdfData } from "@/server/pdf/quotation-data";
import { receiptFileName, renderReceiptPdf } from "@/server/pdf/receipt-pdf";
import { sum } from "@/lib/money";

export const runtime = "nodejs";

/** Payment receipt PDF. RLS decides which payments the member can open. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const user = await getUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/payments", request.url));
  const membership = await getActiveMembership();
  if (!membership) return new NextResponse("Not found", { status: 404 });
  const org = membership.organizationId;
  const supabase = await createClient();
  const { data: p } = await supabase.from("payments").select("receipt_number, amount, paid_at, mode, reference, is_advance, notes, status, quotation_id").eq("organization_id", org).eq("id", id).maybeSingle();
  if (!p || !p.quotation_id || !p.receipt_number || !["captured", "void"].includes(p.status)) return new NextResponse("Not found", { status: 404 });
  const [data, { data: all }] = await Promise.all([
    loadQuotationPdfData(supabase, org, p.quotation_id),
    supabase.from("payments").select("amount, paid_at").eq("organization_id", org).eq("quotation_id", p.quotation_id).eq("status", "captured").lte("paid_at", p.paid_at),
  ]);
  if (!data) return new NextResponse("Not found", { status: 404 });
  const paidToDate = sum((all ?? []).map((r) => r.amount)).toFixed(2);
  const pdf = await renderReceiptPdf({ ...data, payment: { ...p, receipt_number: p.receipt_number, amount: String(p.amount) }, paidToDate });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${request.nextUrl.searchParams.get("download") === "1" ? "attachment" : "inline"}; filename="${receiptFileName(p.receipt_number)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
