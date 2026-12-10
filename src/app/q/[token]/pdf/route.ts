import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/server/db/admin";
import { loadQuotationPdfData } from "@/server/pdf/quotation-data";
import { pdfFileName, renderQuotationPdf } from "@/server/pdf/quotation-pdf";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { hashToken } from "@/server/services/invitations";
import { lookupPortalToken } from "@/server/services/portal";

export const runtime = "nodejs";

/** Customer PDF download through a portal link. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    await rateLimit("portal-pdf:ip", await clientIp(), 30, 600);
  } catch {
    return new NextResponse("Too many requests", { status: 429 });
  }
  const t = await lookupPortalToken(token);
  if (!t) return new NextResponse("This link is no longer valid.", { status: 404 });
  const admin = createAdminClient();
  const data = await loadQuotationPdfData(admin, t.organization_id, t.quotation_id);
  if (!data) return new NextResponse("Not found", { status: 404 });
  const pdf = await renderQuotationPdf(data);
  await admin.rpc("portal_respond", { p_token_hash: hashToken(token), p_action: "downloaded", p_message: null, p_signer: null, p_ip: null, p_user_agent: null });
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${pdfFileName(data.q.number)}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
