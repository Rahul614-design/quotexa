import "server-only";
import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatDate } from "@/lib/dates";
import { stateName } from "@/lib/india";
import { amountInWordsINR, D } from "@/lib/money";
import type { PdfData } from "./quotation-data";

// Inter, bundled in /assets/fonts (SIL Open Font License). The "latin-ext"
// cut carries the rupee sign, so amounts use it for the symbol.
const fontDir = path.join(process.cwd(), "assets", "fonts");
Font.register({ family: "Inter", fonts: [400, 600, 700].map((w) => ({ src: path.join(fontDir, `inter-latin-${w}.woff`), fontWeight: w })) });
Font.register({ family: "InterExt", fonts: [400, 600, 700].map((w) => ({ src: path.join(fontDir, `inter-latin-ext-${w}.woff`), fontWeight: w })) });
Font.registerHyphenationCallback((word) => [word]);

const num = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });
const amt = (v: string | null | undefined) => num.format(D(v).toNumber());

const NAVY = "#0B1B3F";
const MUTED = "#51607A";
const LINE = "#E4E8F0";

const s = StyleSheet.create({
  page: { fontFamily: "Inter", fontSize: 9, color: NAVY, paddingTop: 36, paddingBottom: 56, paddingHorizontal: 36 },
  row: { flexDirection: "row" },
  muted: { color: MUTED },
  h1: { fontSize: 20, fontWeight: 700, letterSpacing: 0.5, lineHeight: 1.1, marginBottom: 2 },
  label: { fontSize: 7.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 2 },
  th: { fontSize: 7.5, fontWeight: 600, color: "#FFFFFF", paddingVertical: 5, paddingHorizontal: 4 },
  td: { paddingVertical: 5, paddingHorizontal: 4 },
  right: { textAlign: "right" },
  footer: { position: "absolute", bottom: 24, left: 36, right: 36, fontSize: 7.5, color: MUTED, flexDirection: "row", justifyContent: "space-between" },
});

const COLS = { n: "5%", item: "37%", hsn: "10%", qty: "10%", rate: "13%", gst: "8%", amount: "17%" };

function Rupee({ v, bold }: { v: string | null | undefined; bold?: boolean }) {
  return <Text style={bold ? { fontWeight: 700 } : undefined}><Text style={{ fontFamily: "InterExt" }}>₹</Text>{amt(v)}</Text>;
}

function Lines({ lines, brand }: { lines: PdfData["lines"]; brand: string }) {
  return (
    <View>
      <View style={[s.row, { backgroundColor: brand }]} fixed>
        <Text style={[s.th, { width: COLS.n }]}>#</Text>
        <Text style={[s.th, { width: COLS.item }]}>Item</Text>
        <Text style={[s.th, { width: COLS.hsn }]}>HSN/SAC</Text>
        <Text style={[s.th, s.right, { width: COLS.qty }]}>Qty</Text>
        <Text style={[s.th, s.right, { width: COLS.rate }]}>Rate</Text>
        <Text style={[s.th, s.right, { width: COLS.gst }]}>GST</Text>
        <Text style={[s.th, s.right, { width: COLS.amount }]}>Amount</Text>
      </View>
      {lines.map((l, i) => {
        const discount = D(l.list_price).times(D(l.quantity)).minus(D(l.taxable_amount));
        return (
          <View key={i} style={[s.row, { borderBottomWidth: 0.5, borderBottomColor: LINE }]} wrap={false}>
            <Text style={[s.td, { width: COLS.n }, s.muted]}>{i + 1}</Text>
            <View style={[s.td, { width: COLS.item }]}>
              <Text style={{ fontWeight: 600 }}>{l.name}</Text>
              {l.description ? <Text style={[s.muted, { fontSize: 8 }]}>{l.description}</Text> : null}
              {l.sku ? <Text style={[s.muted, { fontSize: 7.5 }]}>SKU {l.sku}</Text> : null}
              {discount.gt(0.004) ? <Text style={[s.muted, { fontSize: 7.5 }]}>Discount <Rupee v={discount.toString()} /></Text> : null}
            </View>
            <Text style={[s.td, { width: COLS.hsn }, s.muted]}>{l.hsn_sac ?? ""}</Text>
            <Text style={[s.td, s.right, { width: COLS.qty }]}>{qtyFmt.format(Number(l.quantity))} {l.unit}</Text>
            <Text style={[s.td, s.right, { width: COLS.rate }]}>{amt(l.list_price)}</Text>
            <Text style={[s.td, s.right, { width: COLS.gst }]}>{Number(l.tax_rate)}%</Text>
            <Text style={[s.td, s.right, { width: COLS.amount }]}>{amt(l.taxable_amount)}</Text>
          </View>
        );
      })}
    </View>
  );
}

export function QuotationDocument({ d }: { d: PdfData }) {
  const brand = d.settings.brand_color;
  const q = d.q;
  const included = d.lines.filter((l) => !l.is_optional);
  const optional = d.lines.filter((l) => l.is_optional);
  const total = (label: string, v: string | null, opts: { bold?: boolean; minus?: boolean } = {}) => (
    <View style={[s.row, { justifyContent: "space-between", paddingVertical: 2.5 }]}>
      <Text style={opts.bold ? { fontWeight: 700 } : s.muted}>{label}</Text>
      <Text style={opts.bold ? { fontWeight: 700 } : undefined}>{opts.minus ? "−" : ""}<Rupee v={v} /></Text>
    </View>
  );
  return (
    <Document title={`Quotation ${q.number}`} author={d.org.name} creator="Quotexa" producer="Quotexa">
      <Page size="A4" style={s.page}>
        <View style={s.footer} fixed>
          <Text>{q.number} · {d.org.name}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
        {/* No lineHeight on Page or wrappers: in react-pdf 4 it hides the fixed footer. */}
        <View>
        <View style={[s.row, { justifyContent: "space-between", alignItems: "flex-start" }]}>
          <View style={{ width: "58%" }}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt */}
            {d.org.logo ? <Image src={d.org.logo} style={{ maxHeight: 48, maxWidth: 160, objectFit: "contain", marginBottom: 8 }} /> : null}
            <Text style={{ fontSize: 13, fontWeight: 700 }}>{d.org.legal_name || d.org.name}</Text>
            {d.org.address ? <Text style={s.muted}>{d.org.address}</Text> : null}
            <Text style={s.muted}>{[d.org.phone, d.org.email, d.org.website].filter(Boolean).join("  ·  ")}</Text>
            {d.org.gstin ? <Text>GSTIN {d.org.gstin}{d.org.pan ? `   PAN ${d.org.pan}` : ""}</Text> : null}
          </View>
          <View style={{ width: "38%", alignItems: "flex-end" }}>
            <Text style={[s.h1, { color: brand }]}>QUOTATION</Text>
            <Text style={{ fontWeight: 600, marginTop: 4 }}>{q.number}{d.version > 1 ? `  (v${d.version})` : ""}</Text>
            <Text style={s.muted}>Date: {formatDate(q.quote_date)}</Text>
            <Text style={s.muted}>Valid until: {formatDate(q.valid_until)}</Text>
          </View>
        </View>

        <View style={{ height: 2, backgroundColor: brand, marginVertical: 14 }} />

        <View style={[s.row, { justifyContent: "space-between", marginBottom: 14 }]}>
          <View style={{ width: "48%" }}>
            <Text style={s.label}>Quotation for</Text>
            <Text style={{ fontWeight: 600 }}>{d.customer.company_name || d.customer.name}</Text>
            {d.customer.company_name ? <Text>{d.customer.name}</Text> : null}
            {d.customer.billing ? <Text style={s.muted}>{d.customer.billing}</Text> : null}
            <Text style={s.muted}>{[d.customer.phone, d.customer.email].filter(Boolean).join("  ·  ")}</Text>
            {d.customer.gstin ? <Text>GSTIN {d.customer.gstin}</Text> : null}
          </View>
          <View style={{ width: "48%" }}>
            {d.customer.shipping && d.customer.shipping !== d.customer.billing ? (<><Text style={s.label}>Site / delivery address</Text><Text style={s.muted}>{d.customer.shipping}</Text></>) : null}
            <Text style={[s.label, { marginTop: 6 }]}>Subject</Text>
            <Text>{q.title}</Text>
            {d.placeOfSupply ? <Text style={s.muted}>Place of supply: {stateName(d.placeOfSupply)} ({d.placeOfSupply})</Text> : null}
          </View>
        </View>

        <Lines lines={included} brand={brand} />

        <View style={[s.row, { justifyContent: "space-between", marginTop: 12 }]} wrap={false}>
          <View style={{ width: "52%" }}>
            <Text style={s.label}>Amount in words</Text>
            <Text style={{ fontWeight: 600 }}>{amountInWordsINR(q.grand_total)}</Text>
          </View>
          <View style={{ width: "42%" }}>
            {total("Sub-total (list price)", q.subtotal)}
            {D(q.discount_total).gt(0) ? total("Discount", q.discount_total, { minus: true }) : null}
            {d.charges.map((c, i) => <View key={i}>{total(c.label, c.amount)}</View>)}
            {total("Taxable value", q.taxable_total)}
            {d.isInterState ? total("IGST", q.igst_total) : (<>{total("CGST", q.cgst_total)}{total("SGST", q.sgst_total)}</>)}
            {D(q.round_off).isZero() ? null : total("Round off", q.round_off)}
            <View style={{ borderTopWidth: 1, borderTopColor: NAVY, marginTop: 3, paddingTop: 3 }}>
              <View style={[s.row, { justifyContent: "space-between" }]}>
                <Text style={{ fontWeight: 700, fontSize: 11 }}>Grand total</Text>
                <Text style={{ fontWeight: 700, fontSize: 11 }}><Rupee v={q.grand_total} /></Text>
              </View>
            </View>
          </View>
        </View>

        {optional.length > 0 ? (
          <View style={{ marginTop: 16 }} wrap={optional.length > 8}>
            <Text style={[s.label, { marginBottom: 4 }]}>Optional items (not included in the total)</Text>
            <Lines lines={optional} brand={brand} />
          </View>
        ) : null}

        {q.notes ? (<View style={{ marginTop: 16 }} wrap={false}><Text style={s.label}>Note</Text><Text>{q.notes}</Text></View>) : null}
        {q.payment_terms ? (<View style={{ marginTop: 12 }} wrap={false}><Text style={s.label}>Payment terms</Text><Text>{q.payment_terms}</Text></View>) : null}
        {q.terms ? (<View style={{ marginTop: 12 }}><Text style={s.label}>Terms and conditions</Text><Text style={{ fontSize: 8 }}>{q.terms}</Text></View>) : null}

        <View style={[s.row, { justifyContent: "flex-end", marginTop: 36 }]} wrap={false}>
          <View style={{ width: 200, alignItems: "center" }}>
            <Text style={{ fontWeight: 600 }}>For {d.org.legal_name || d.org.name}</Text>
            <View style={{ height: 40 }} />
            <View style={{ borderTopWidth: 0.75, borderTopColor: NAVY, width: "100%", paddingTop: 3, alignItems: "center" }}>
              <Text style={s.muted}>{d.settings.signature_label}</Text>
            </View>
          </View>
        </View>
        </View>
      </Page>
    </Document>
  );
}

export async function renderQuotationPdf(d: PdfData): Promise<Buffer> {
  return renderToBuffer(<QuotationDocument d={d} />);
}

/** A safe file name such as Quotation-QT-2026-27-0001.pdf */
export const pdfFileName = (number: string | null | undefined) => `Quotation-${String(number ?? "draft").replace(/[^A-Za-z0-9-]+/g, "-")}.pdf`;
