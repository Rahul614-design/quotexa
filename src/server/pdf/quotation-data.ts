import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { detectImageType } from "@/server/files";
import { stateName } from "@/lib/india";

export type PdfLine = { name: string; description: string | null; sku: string | null; hsn_sac: string | null; unit: string; quantity: string; list_price: string; taxable_amount: string; tax_rate: string; tax_amount: string; line_total: string; is_optional: boolean };
export type PdfData = {
  org: { name: string; legal_name: string | null; address: string; gstin: string | null; pan: string | null; email: string | null; phone: string | null; website: string | null; logo: string | null };
  settings: { brand_color: string; signature_label: string };
  q: Record<string, string | null>;
  isInterState: boolean;
  version: number;
  customer: { name: string; company_name: string | null; gstin: string | null; email: string | null; phone: string | null; billing: string; shipping: string };
  lines: PdfLine[];
  charges: { label: string; amount: string; tax_rate: string; tax_amount: string }[];
  placeOfSupply: string | null;
};

const addr = (a: Record<string, string | null> | null | undefined, state?: string | null) =>
  a ? [a.line1, a.line2, a.city, state ?? stateName(a.state_code) ?? a.state_code, a.postal_code].filter(Boolean).join(", ") : "";

/**
 * Loads what a quotation PDF shows. `client` is either the user's own client
 * (RLS) or, for the customer portal, the admin client after the portal token
 * was verified; in both cases the organization id is already checked.
 * With `version`, the stored snapshot of that version is used instead.
 */
export async function loadQuotationPdfData(client: SupabaseClient, organizationId: string, quotationId: string, version?: number | null): Promise<PdfData | null> {
  const [{ data: q }, { data: org }, { data: settings }] = await Promise.all([
    client.from("quotations").select("*").eq("organization_id", organizationId).eq("id", quotationId).is("deleted_at", null).maybeSingle(),
    client.from("organizations").select("name, legal_name, address_line1, address_line2, city, state, state_code, postal_code, gstin, pan, email, phone, website, logo_path").eq("id", organizationId).single(),
    client.from("organization_settings").select("brand_color, signature_label").eq("organization_id", organizationId).single(),
  ]);
  if (!q || !org) return null;

  let quotation: Record<string, unknown> = q;
  let lines: Record<string, unknown>[];
  let charges: Record<string, unknown>[];
  if (version && version !== q.version) {
    const { data: v } = await client.from("quotation_versions").select("snapshot").eq("organization_id", organizationId).eq("quotation_id", quotationId).eq("version", version).maybeSingle();
    if (!v) return null;
    const snap = v.snapshot as { quotation: Record<string, unknown>; items: Record<string, unknown>[]; charges: Record<string, unknown>[] };
    quotation = snap.quotation;
    lines = snap.items;
    charges = snap.charges;
  } else {
    const [items, ch] = await Promise.all([
      client.from("quotation_items").select("*").eq("organization_id", organizationId).eq("quotation_id", quotationId).order("position"),
      client.from("quotation_charges").select("*").eq("organization_id", organizationId).eq("quotation_id", quotationId).order("position"),
    ]);
    lines = items.data ?? [];
    charges = ch.data ?? [];
  }

  const { data: customer } = await client.from("customers").select("name, company_name, gstin, email, phone, billing_address, shipping_address").eq("organization_id", organizationId).eq("id", quotation.customer_id as string).maybeSingle();

  // Logo as a data URI (react-pdf supports PNG and JPEG only).
  let logo: string | null = null;
  if (org.logo_path) {
    const { data: file } = await client.storage.from("org-assets").download(org.logo_path);
    if (file) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const type = detectImageType(bytes);
      if (type === "png" || type === "jpg") logo = `data:image/${type === "png" ? "png" : "jpeg"};base64,${Buffer.from(bytes).toString("base64")}`;
    }
  }

  const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
  return {
    org: {
      name: org.name, legal_name: org.legal_name, gstin: org.gstin, pan: org.pan, email: org.email, phone: org.phone, website: org.website, logo,
      address: [org.address_line1, org.address_line2, org.city, org.state || stateName(org.state_code), org.postal_code].filter(Boolean).join(", "),
    },
    settings: { brand_color: settings?.brand_color ?? "#2563EB", signature_label: settings?.signature_label ?? "Authorised Signatory" },
    q: Object.fromEntries(Object.entries(quotation).map(([k, v]) => [k, s(v)])),
    isInterState: Boolean(quotation.is_inter_state),
    version: Number(quotation.version),
    customer: {
      name: customer?.name ?? "", company_name: customer?.company_name ?? null, gstin: customer?.gstin ?? null, email: customer?.email ?? null, phone: customer?.phone ?? null,
      billing: addr(customer?.billing_address as Record<string, string | null>), shipping: addr(customer?.shipping_address as Record<string, string | null>),
    },
    lines: lines.map((l) => ({
      name: String(l.name), description: s(l.description), sku: s(l.sku), hsn_sac: s(l.hsn_sac), unit: String(l.unit), quantity: String(l.quantity), list_price: String(l.list_price),
      taxable_amount: String(l.taxable_amount), tax_rate: String(l.tax_rate), tax_amount: String(l.tax_amount), line_total: String(l.line_total), is_optional: Boolean(l.is_optional),
    })),
    charges: charges.map((c) => ({ label: String(c.label), amount: String(c.amount), tax_rate: String(c.tax_rate), tax_amount: String(c.tax_amount) })),
    placeOfSupply: s(quotation.place_of_supply_state),
  };
}
