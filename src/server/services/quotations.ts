import "server-only";
import { D, toMoney } from "@/lib/money";
import { can } from "@/lib/permissions";
import { priceQuotation, PricingError, type LineInput, type PricingResult, type PricingRule } from "@/lib/pricing/engine";
import type { QuotationInput } from "@/lib/validation/quotation";
import type { Membership, SessionUser } from "@/server/auth/session";
import { createAdminClient } from "@/server/db/admin";
import { createClient } from "@/server/db/server";
import { fromDbError, UserFacingError } from "@/server/errors";

type Ctx = { user: SessionUser; membership: Membership };

export const EDITABLE_STATUSES = ["draft", "pending_approval", "approved", "sent", "viewed"] as const;

/** Item snapshot fields that come from the catalogue, never from the browser. */
type Snapshot = { productId: string | null; variantId: string | null; categoryId: string | null; sku: string | null; unit: string; hsnSac: string | null; listPrice: string; costPrice: string; taxRate: string };

export type PricedQuotation = {
  input: QuotationInput;
  result: PricingResult;
  snapshots: Snapshot[];
  isInterState: boolean;
  placeOfSupply: string | null;
  ownerId: string;
};

/**
 * Loads everything the pricing engine needs from the database, under the
 * caller's own permissions (RLS), and prices the quotation. Catalogue items
 * are priced from the catalogue; only custom lines use typed prices.
 */
export async function priceInput(input: QuotationInput, ctx: Ctx): Promise<PricedQuotation> {
  const supabase = await createClient();
  const org = ctx.membership.organizationId;
  const productIds = [...new Set(input.items.map((i) => i.productId).filter((x): x is string => !!x))];
  const variantIds = [...new Set(input.items.map((i) => i.variantId).filter((x): x is string => !!x))];

  const [customer, organization, settings, products, variants, rulesAllowed] = await Promise.all([
    supabase.from("customers").select("id, state_code, deleted_at").eq("organization_id", org).eq("id", input.customerId).maybeSingle(),
    supabase.from("organizations").select("state_code").eq("id", org).single(),
    supabase.from("organization_settings").select("round_off_total, minimum_margin_percent").eq("organization_id", org).single(),
    productIds.length
      ? supabase.from("products").select("id, category_id, sku, unit, hsn_sac, cost_price, selling_price, tax_rate, deleted_at").eq("organization_id", org).in("id", productIds)
      : Promise.resolve({ data: [], error: null }),
    variantIds.length
      ? supabase.from("product_variants").select("id, product_id, sku, cost_price, selling_price, deleted_at").eq("organization_id", org).in("id", variantIds)
      : Promise.resolve({ data: [], error: null }),
    supabase.rpc("org_has_feature", { p_org: org, p_feature: "advanced_pricing" }),
  ]);
  for (const r of [customer, organization, settings, products, variants]) if (r.error) throw fromDbError(r.error, "We couldn't load the quotation data.");
  if (!customer.data || customer.data.deleted_at) throw new UserFacingError("Choose a customer you have access to.");

  let rules: PricingRule[] = [];
  if (rulesAllowed.data === true) {
    const { data, error } = await supabase.from("pricing_rules").select("*").eq("organization_id", org).eq("is_active", true);
    if (error) throw fromDbError(error, "We couldn't load pricing rules.");
    rules = (data ?? []).map((r) => ({
      id: r.id, name: r.name, scope: r.scope, categoryId: r.category_id, productId: r.product_id, customerId: r.customer_id,
      minQuantity: r.min_quantity, discountType: r.discount_type, discountValue: String(r.discount_value), priority: r.priority,
      stackable: r.stackable, startsAt: r.starts_at, endsAt: r.ends_at, isActive: r.is_active,
    }));
  }

  const productMap = new Map((products.data ?? []).map((p) => [p.id, p]));
  const variantMap = new Map((variants.data ?? []).map((v) => [v.id, v]));
  const snapshots: Snapshot[] = input.items.map((item, idx) => {
    if (!item.productId) {
      return { productId: null, variantId: null, categoryId: null, sku: null, unit: item.unit, hsnSac: item.hsnSac, listPrice: item.listPrice!, costPrice: "0", taxRate: item.taxRate! };
    }
    const p = productMap.get(item.productId);
    if (!p || p.deleted_at) throw new UserFacingError(`Line ${idx + 1}: that product is no longer in the catalogue.`);
    const v = item.variantId ? variantMap.get(item.variantId) : null;
    if (item.variantId && (!v || v.product_id !== p.id || v.deleted_at)) throw new UserFacingError(`Line ${idx + 1}: that variant is no longer available.`);
    return {
      productId: p.id,
      variantId: v?.id ?? null,
      categoryId: p.category_id,
      sku: v?.sku || p.sku,
      unit: p.unit,
      hsnSac: p.hsn_sac,
      listPrice: String(v?.selling_price ?? p.selling_price),
      costPrice: String(v?.cost_price ?? p.cost_price),
      taxRate: String(p.tax_rate),
    };
  });

  const orgState = (organization.data?.state_code ?? null) as string | null;
  const placeOfSupply = input.placeOfSupply ?? (customer.data.state_code as string | null) ?? orgState;
  const isInterState = !!orgState && !!placeOfSupply && orgState !== placeOfSupply;

  const lines: LineInput[] = input.items.map((item, i) => ({
    productId: snapshots[i].productId,
    categoryId: snapshots[i].categoryId,
    quantity: item.quantity,
    listPrice: snapshots[i].listPrice,
    costPrice: snapshots[i].costPrice,
    taxRate: snapshots[i].taxRate,
    isOptional: item.isOptional,
    discountType: item.discountType,
    discountValue: item.discountValue,
  }));

  let result: PricingResult;
  try {
    result = priceQuotation({
      lines,
      charges: input.charges,
      rules,
      customerId: input.customerId,
      isInterState,
      pricesIncludeTax: input.pricesIncludeTax,
      quoteDiscountType: input.discountType,
      quoteDiscountValue: input.discountValue,
      roundOff: settings.data?.round_off_total ?? true,
      minimumMarginPercent: settings.data?.minimum_margin_percent == null ? null : String(settings.data.minimum_margin_percent),
    });
  } catch (e) {
    if (e instanceof PricingError) throw new UserFacingError(e.message);
    throw e;
  }

  let ownerId = ctx.user.id;
  if (input.ownerId && input.ownerId !== ctx.user.id && can(ctx.membership.role, "quotations.view_all")) {
    const { data } = await supabase.from("organization_members").select("user_id").eq("organization_id", org).eq("user_id", input.ownerId).eq("status", "active").maybeSingle();
    if (!data) throw new UserFacingError("Choose an active team member as the quotation owner.");
    ownerId = input.ownerId;
  }

  return { input, result, snapshots, isInterState, placeOfSupply, ownerId };
}

/** Loads a quotation the caller may edit (RLS decides visibility; owners or managers may edit). */
export async function loadEditableQuotation(id: string, ctx: Ctx) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("quotations").select("id, owner_id, status, lock_version, number").eq("organization_id", ctx.membership.organizationId).eq("id", id).is("deleted_at", null).maybeSingle();
  if (error) throw fromDbError(error);
  if (!data) throw new UserFacingError("Quotation not found, or you don't have access to it.", "not_found");
  if (data.owner_id !== ctx.user.id && !can(ctx.membership.role, "quotations.view_all")) {
    throw new UserFacingError("Only the quotation's owner or a manager can change it.", "forbidden");
  }
  return data;
}

/** Writes a priced quotation atomically through save_quotation(). */
export async function persistQuotation(priced: PricedQuotation, ctx: Ctx, extra: { duplicatedFrom?: string | null } = {}) {
  const { input, result, snapshots } = priced;
  const payload = {
    id: input.id,
    lock_version: input.lockVersion,
    customer_id: input.customerId,
    owner_id: priced.ownerId,
    title: input.title,
    manual_number: input.id ? null : input.manualNumber,
    quote_date: input.quoteDate,
    valid_until: input.validUntil,
    place_of_supply_state: priced.placeOfSupply,
    is_inter_state: priced.isInterState,
    prices_include_tax: input.pricesIncludeTax,
    discount_type: input.discountType,
    discount_value: input.discountValue,
    terms: input.terms,
    payment_terms: input.paymentTerms,
    notes: input.notes,
    internal_notes: input.internalNotes,
    duplicated_from: extra.duplicatedFrom ?? null,
    totals: {
      subtotal: result.subtotal,
      discount_total: result.discountTotal,
      charges_total: result.chargesTotal,
      taxable_total: result.taxableTotal,
      cgst_total: result.cgstTotal,
      sgst_total: result.sgstTotal,
      igst_total: result.igstTotal,
      tax_total: result.taxTotal,
      round_off: result.roundOff,
      grand_total: result.grandTotal,
      cost_total: result.costTotal,
      gross_profit: result.grossProfit,
      margin_percent: result.marginPercent,
      effective_discount_percent: result.effectiveDiscountPercent,
    },
    items: input.items.map((item, i) => {
      const l = result.lines[i];
      const s = snapshots[i];
      return {
        position: i,
        product_id: s.productId,
        variant_id: s.variantId,
        name: item.name,
        description: item.description,
        sku: s.sku,
        unit: s.unit,
        hsn_sac: s.hsnSac,
        is_optional: item.isOptional,
        quantity: l.quantity,
        list_price: l.listPrice,
        unit_price: l.unitPrice,
        cost_price: l.costPrice,
        discount_type: l.discountType,
        discount_value: l.discountValue,
        discount_amount: l.discountAmount,
        quote_discount_share: l.quoteDiscountShare,
        applied_rules: l.appliedRules,
        taxable_amount: l.taxableAmount,
        tax_rate: l.taxRate,
        cgst_amount: l.cgst,
        sgst_amount: l.sgst,
        igst_amount: l.igst,
        tax_amount: l.taxAmount,
        line_total: l.lineTotal,
      };
    }),
    charges: result.charges.map((c, i) => ({ kind: c.kind, label: c.label, amount: c.amount, tax_rate: c.taxRate, tax_amount: c.taxAmount, position: i })),
  };

  const { data, error } = await createAdminClient().rpc("save_quotation", { p_org: ctx.membership.organizationId, p_actor: ctx.user.id, p: payload });
  if (error) {
    if (error.hint === "conflict") throw new UserFacingError(error.message, "conflict");
    throw fromDbError(error, "We couldn't save the quotation.");
  }
  const row = (Array.isArray(data) ? data[0] : data) as { id: string; number: string; lock_version: number; version: number; status: string };
  return row;
}

/** Loads a saved quotation as builder input (for edit and duplicate). */
export async function quotationToInput(id: string, organizationId: string) {
  const supabase = await createClient();
  const [q, items, charges] = await Promise.all([
    supabase.from("quotations").select("*").eq("organization_id", organizationId).eq("id", id).is("deleted_at", null).maybeSingle(),
    supabase.from("quotation_items").select("*").eq("organization_id", organizationId).eq("quotation_id", id).order("position"),
    supabase.from("quotation_charges").select("*").eq("organization_id", organizationId).eq("quotation_id", id).order("position"),
  ]);
  if (q.error || items.error || charges.error) throw new Error("Could not load quotation");
  if (!q.data) return null;
  const n = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return {
    quotation: q.data,
    input: {
      id: q.data.id as string,
      lockVersion: q.data.lock_version as number,
      customerId: q.data.customer_id as string,
      ownerId: q.data.owner_id as string,
      title: q.data.title as string,
      quoteDate: q.data.quote_date as string,
      validUntil: q.data.valid_until as string,
      placeOfSupply: (q.data.place_of_supply_state as string | null) ?? "",
      pricesIncludeTax: q.data.prices_include_tax as boolean,
      discountType: q.data.discount_type as "percent" | "fixed" | null,
      discountValue: n(Number(q.data.discount_value) ? q.data.discount_value : ""),
      terms: n(q.data.terms),
      paymentTerms: n(q.data.payment_terms),
      notes: n(q.data.notes),
      internalNotes: n(q.data.internal_notes),
      items: (items.data ?? []).map((i) => ({
        productId: i.product_id as string | null,
        variantId: i.variant_id as string | null,
        name: i.name as string,
        description: n(i.description),
        unit: i.unit as string,
        hsnSac: n(i.hsn_sac),
        quantity: String(Number(i.quantity)),
        // Custom lines: show the price the way it was typed (with GST if the quote is tax-inclusive).
        listPrice: i.product_id ? undefined : q.data.prices_include_tax ? toMoney(D(i.list_price).times(D(i.tax_rate).div(100).plus(1))) : String(i.list_price),
        taxRate: i.product_id ? undefined : String(Number(i.tax_rate)),
        isOptional: i.is_optional as boolean,
        discountType: i.discount_type as "percent" | "fixed" | null,
        discountValue: Number(i.discount_value) ? String(Number(i.discount_value)) : "",
      })),
      charges: (charges.data ?? []).map((c) => ({ kind: c.kind as "shipping" | "installation" | "packaging" | "other", label: c.label as string, amount: String(c.amount), taxRate: String(Number(c.tax_rate)) })),
    },
  };
}
