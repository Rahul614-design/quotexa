import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PdfData } from "@/server/pdf/quotation-data";
import { pdfFileName, renderQuotationPdf } from "@/server/pdf/quotation-pdf";

const sample: PdfData = {
  org: { name: "Tiwari Interiors", legal_name: "Tiwari Interiors Pvt Ltd", address: "12 MG Road, Pune, Maharashtra, 411001", gstin: "27AAPFU0939F1ZV", pan: null, email: "hello@example.in", phone: "+91 98765 43210", website: null, logo: null },
  settings: { brand_color: "#2563EB", signature_label: "Authorised Signatory" },
  q: { number: "QT/2026-27/0001", title: "Modular kitchen, 3BHK", quote_date: "2026-12-10", valid_until: "2026-12-25", subtotal: "125000.00", discount_total: "6250.00", taxable_total: "123750.00", cgst_total: "11137.50", sgst_total: "11137.50", igst_total: "0", round_off: "0.00", grand_total: "146025.00", notes: "Thank you for the opportunity.", payment_terms: "50% advance, balance on installation", terms: "Prices valid for 15 days.\nInstallation within 30 days of advance." },
  isInterState: false,
  version: 1,
  customer: { name: "Anita Mehta", company_name: null, gstin: null, email: "anita@example.in", phone: null, billing: "Flat 4B, Baner, Pune, 27, 411045", shipping: "Flat 4B, Baner, Pune, 27, 411045" },
  lines: [
    { name: "Base cabinet 600 mm", description: "Marine ply, acrylic finish", sku: "BC-600", hsn_sac: "9403", unit: "nos", quantity: "6", list_price: "12500.00", taxable_amount: "71250.00", tax_rate: "18", tax_amount: "12825.00", line_total: "84075.00", is_optional: false },
    { name: "Quartz countertop", description: null, sku: null, hsn_sac: "6810", unit: "rft", quantity: "20", list_price: "2500.00", taxable_amount: "47500.00", tax_rate: "18", tax_amount: "8550.00", line_total: "56050.00", is_optional: false },
    { name: "Chimney", description: null, sku: null, hsn_sac: null, unit: "nos", quantity: "1", list_price: "18000.00", taxable_amount: "18000.00", tax_rate: "18", tax_amount: "3240.00", line_total: "21240.00", is_optional: true },
  ],
  charges: [{ label: "Installation", amount: "5000.00", tax_rate: "18", tax_amount: "900.00" }],
  placeOfSupply: "27",
};

describe("quotation PDF", () => {
  it("renders a valid PDF with Indian formatting", async () => {
    const pdf = await renderQuotationPdf(sample);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(5000);
    if (process.env.PDF_SAMPLE_OUT) writeFileSync(process.env.PDF_SAMPLE_OUT, pdf);
  }, 30000);
  it("makes safe file names", () => {
    expect(pdfFileName("QT/2026-27/0001")).toBe("Quotation-QT-2026-27-0001.pdf");
    expect(pdfFileName('a"b\\c')).toBe("Quotation-a-b-c.pdf");
  });
});

describe("receipt PDF", () => {
  it("renders an advance receipt", async () => {
    const { renderReceiptPdf, receiptFileName } = await import("@/server/pdf/receipt-pdf");
    const pdf = await renderReceiptPdf({ ...sample, payment: { receipt_number: "RCPT/2026-27/0001", amount: "50000.00", paid_at: "2026-12-10T06:30:00Z", mode: "upi", reference: "UTR 4421", is_advance: true, notes: null, status: "captured" }, paidToDate: "50000.00" });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    if (process.env.RECEIPT_SAMPLE_OUT) writeFileSync(process.env.RECEIPT_SAMPLE_OUT, pdf);
    expect(receiptFileName("RCPT/2026-27/0001")).toBe("Receipt-RCPT-2026-27-0001.pdf");
  }, 30000);
});
