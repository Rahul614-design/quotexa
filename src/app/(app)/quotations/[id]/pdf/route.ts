import { NextResponse, type NextRequest } from "next/server";
import { getActiveMembership, getUser } from "@/server/auth/session";
import { createClient } from "@/server/db/server";
import { loadQuotationPdfData } from "@/server/pdf/quotation-data";
import { pdfFileName, renderQuotationPdf } from "@/server/pdf/quotation-pdf";

export const runtime = "nodejs";

/** Quotation PDF for signed-in team members. RLS decides which quotations they can open. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const user = await getUser();
  if (!user) return NextResponse.redirect(new URL(`/login?next=/quotations/${id}`, request.url));
  const membership = await getActiveMembership();
  if (!membership) return new NextResponse("Not found", { status: 404 });

  const versionParam = request.nextUrl.searchParams.get("version");
  const version = versionParam && /^\d{1,4}$/.test(versionParam) ? Number(versionParam) : null;
  const data = await loadQuotationPdfData(await createClient(), membership.organizationId, id, version);
  if (!data) return new NextResponse("Not found", { status: 404 });

  const pdf = await renderQuotationPdf(data);
  const download = request.nextUrl.searchParams.get("download") === "1";
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${pdfFileName(data.q.number)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
