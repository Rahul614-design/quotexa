import { D, Decimal, toMoney } from "@/lib/money";

/**
 * Quotexa pricing engine.
 *
 * Pure and deterministic: the same input always gives the same output, with
 * decimal arithmetic throughout (no floating point). The server runs it on
 * every save using catalogue prices and rules loaded from the database; it
 * never trusts totals sent by the browser. The browser may run it too, only
 * to preview numbers while typing.
 *
 * Order of operations for each line:
 *   1. list price (catalogue snapshot; converted to ex-GST if prices include tax)
 *   2. pricing rules -> unit price
 *   3. manual line discount (percent or fixed amount for the line)
 *   4. share of the quote-level discount (spread in proportion to line value)
 *   5. GST on what remains: CGST + SGST within a state, IGST across states
 * Optional lines are priced the same way but left out of the totals.
 */

export type DiscountType = "percent" | "fixed";

export type PricingRule = {
  id: string;
  name: string;
  scope: "all" | "category" | "product" | "customer";
  categoryId?: string | null;
  productId?: string | null;
  customerId?: string | null;
  minQuantity?: string | null;
  discountType: DiscountType;
  discountValue: string;
  priority: number;
  stackable: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  isActive?: boolean;
};

export type LineInput = {
  productId?: string | null;
  categoryId?: string | null;
  quantity: string;
  listPrice: string;
  costPrice?: string | null;
  taxRate: string;
  isOptional?: boolean;
  discountType?: DiscountType | null;
  discountValue?: string | null;
};

export type ChargeInput = { kind: string; label: string; amount: string; taxRate: string };

export type PricingInput = {
  lines: LineInput[];
  charges?: ChargeInput[];
  rules?: PricingRule[];
  customerId?: string | null;
  isInterState: boolean;
  pricesIncludeTax?: boolean;
  quoteDiscountType?: DiscountType | null;
  quoteDiscountValue?: string | null;
  roundOff?: boolean;
  minimumMarginPercent?: string | null;
  at?: Date;
};

export type AppliedRule = { id: string; name: string; type: DiscountType; value: string; perUnit: string };

export type LineResult = {
  listPrice: string; // per unit, ex-GST
  unitPrice: string; // per unit after pricing rules
  quantity: string;
  costPrice: string;
  grossAmount: string; // list price × quantity
  ruleDiscount: string;
  discountType: DiscountType | null;
  discountValue: string;
  discountAmount: string; // manual line discount
  quoteDiscountShare: string;
  taxableAmount: string;
  taxRate: string;
  cgst: string;
  sgst: string;
  igst: string;
  taxAmount: string;
  lineTotal: string;
  lineDiscountPercent: string; // all discounts on this line vs list value
  appliedRules: AppliedRule[];
  isOptional: boolean;
};

export type ChargeResult = ChargeInput & { amount: string; taxAmount: string; cgst: string; sgst: string; igst: string };

export type PricingResult = {
  lines: LineResult[];
  charges: ChargeResult[];
  subtotal: string; // list value of included lines
  ruleDiscountTotal: string;
  lineDiscountTotal: string;
  quoteDiscount: string;
  discountTotal: string;
  chargesTotal: string;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  roundOff: string;
  grandTotal: string;
  costTotal: string;
  grossProfit: string;
  marginPercent: string | null;
  effectiveDiscountPercent: string;
  maxLineDiscountPercent: string;
  optionalTotal: string;
  warnings: string[];
};

export class PricingError extends Error {}

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);
const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const pct = (part: Decimal, whole: Decimal) => (whole.isZero() ? ZERO : part.div(whole).times(HUNDRED).toDecimalPlaces(3, Decimal.ROUND_HALF_UP));
const min = (a: Decimal, b: Decimal) => (a.lt(b) ? a : b);

function ruleApplies(rule: PricingRule, line: LineInput, customerId: string | null | undefined, at: Date) {
  if (rule.isActive === false) return false;
  if (rule.startsAt && new Date(rule.startsAt) > at) return false;
  if (rule.endsAt && new Date(rule.endsAt) <= at) return false;
  if (rule.minQuantity && D(line.quantity).lt(D(rule.minQuantity))) return false;
  switch (rule.scope) {
    case "all":
      return true;
    case "category":
      return !!line.categoryId && rule.categoryId === line.categoryId;
    case "product":
      return !!line.productId && rule.productId === line.productId;
    case "customer":
      return !!customerId && rule.customerId === customerId;
  }
}

/** Per-unit discount a rule gives on `price`. */
function ruleDiscountPerUnit(rule: PricingRule, price: Decimal) {
  const v = D(rule.discountValue);
  const off = rule.discountType === "percent" ? price.times(v).div(HUNDRED) : v;
  return min(off, price);
}

/**
 * Picks rules for a line: the single best non-stackable rule (largest saving,
 * then lowest priority number), then every stackable rule in priority order,
 * each applied to the price left by the previous one.
 */
export function applyRules(listPrice: Decimal, line: LineInput, rules: PricingRule[], customerId: string | null | undefined, at: Date) {
  const matching = rules.filter((r) => ruleApplies(r, line, customerId, at));
  const exclusive = matching
    .filter((r) => !r.stackable)
    .map((r) => ({ r, off: ruleDiscountPerUnit(r, listPrice) }))
    .sort((a, b) => b.off.cmp(a.off) || a.r.priority - b.r.priority)[0];
  const stack = matching.filter((r) => r.stackable).sort((a, b) => a.priority - b.priority);
  let price = listPrice;
  const applied: AppliedRule[] = [];
  for (const r of [...(exclusive ? [exclusive.r] : []), ...stack]) {
    const off = r2(ruleDiscountPerUnit(r, price));
    if (off.isZero()) continue;
    price = price.minus(off);
    applied.push({ id: r.id, name: r.name, type: r.discountType, value: D(r.discountValue).toString(), perUnit: toMoney(off) });
  }
  return { unitPrice: price, applied };
}

/** Splits `amount` across `weights` in proportion, in paise, so the parts add up exactly. */
export function allocate(amount: Decimal, weights: Decimal[]): Decimal[] {
  const total = weights.reduce((a, w) => a.plus(w), ZERO);
  if (total.isZero() || amount.isZero()) return weights.map(() => ZERO);
  const paise = amount.times(HUNDRED).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const raw = weights.map((w) => paise.times(w).div(total));
  const floors = raw.map((x) => x.floor());
  let left = paise.minus(floors.reduce((a, f) => a.plus(f), ZERO)).toNumber();
  const order = raw.map((x, i) => ({ i, frac: x.minus(x.floor()) })).sort((a, b) => b.frac.cmp(a.frac) || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i] = floors[i].plus(1);
    left--;
  }
  return floors.map((f) => f.div(HUNDRED));
}

function gst(taxable: Decimal, rate: Decimal, interState: boolean) {
  if (interState) {
    const igst = r2(taxable.times(rate).div(HUNDRED));
    return { cgst: ZERO, sgst: ZERO, igst, total: igst };
  }
  const half = r2(taxable.times(rate).div(200));
  return { cgst: half, sgst: half, igst: ZERO, total: half.plus(half) };
}

function nonNegative(name: string, v: string | null | undefined, max?: Decimal) {
  const d = D(v);
  if (!d.isFinite() || d.isNeg()) throw new PricingError(`${name} cannot be negative`);
  if (max && d.gt(max)) throw new PricingError(`${name} cannot be more than ${max.toString()}`);
  return d;
}

export function priceQuotation(input: PricingInput): PricingResult {
  const at = input.at ?? new Date();
  const rules = input.rules ?? [];
  const warnings: string[] = [];
  if (input.lines.length > 500) throw new PricingError("A quotation can have at most 500 lines");

  // Steps 1 to 3, per line.
  const stage = input.lines.map((line, idx) => {
    const qty = nonNegative(`Line ${idx + 1} quantity`, line.quantity);
    if (qty.isZero()) throw new PricingError(`Line ${idx + 1}: quantity must be more than zero`);
    const rate = nonNegative(`Line ${idx + 1} GST rate`, line.taxRate, HUNDRED);
    let list = nonNegative(`Line ${idx + 1} price`, line.listPrice);
    if (input.pricesIncludeTax) list = r2(list.div(HUNDRED.plus(rate).div(HUNDRED)));
    const cost = nonNegative(`Line ${idx + 1} cost`, line.costPrice);
    const { unitPrice, applied } = applyRules(list, line, rules, input.customerId, at);
    const gross = r2(list.times(qty));
    const afterRules = r2(unitPrice.times(qty));
    const ruleDiscount = gross.minus(afterRules);
    const dType = line.discountType && D(line.discountValue).gt(0) ? line.discountType : null;
    const dValue = dType ? nonNegative(`Line ${idx + 1} discount`, line.discountValue, dType === "percent" ? HUNDRED : undefined) : ZERO;
    const manual = dType === "percent" ? r2(afterRules.times(dValue).div(HUNDRED)) : min(dValue, afterRules);
    if (dType === "fixed" && dValue.gt(afterRules)) warnings.push(`Line ${idx + 1}: discount was capped at the line value`);
    return { line, qty, rate, list, cost, unitPrice, applied, gross, ruleDiscount, dType, dValue, manual, net: afterRules.minus(manual), optional: !!line.isOptional };
  });

  // Step 4: quote-level discount over included lines.
  const included = stage.filter((s) => !s.optional);
  const netIncluded = included.reduce((a, s) => a.plus(s.net), ZERO);
  const qType = input.quoteDiscountType && D(input.quoteDiscountValue).gt(0) ? input.quoteDiscountType : null;
  const qValue = qType ? nonNegative("Quotation discount", input.quoteDiscountValue, qType === "percent" ? HUNDRED : undefined) : ZERO;
  let quoteDiscount = qType === "percent" ? r2(netIncluded.times(qValue).div(HUNDRED)) : min(r2(qValue), netIncluded);
  if (qType === "fixed" && qValue.gt(netIncluded)) warnings.push("The quotation discount was capped at the value of the items");
  quoteDiscount = r2(quoteDiscount);
  const shares = allocate(quoteDiscount, included.map((s) => s.net));
  const shareOf = new Map(included.map((s, i) => [s, shares[i]]));

  // Step 5: tax.
  const lines: LineResult[] = stage.map((s) => {
    const share = shareOf.get(s) ?? ZERO;
    const taxable = s.net.minus(share);
    const t = gst(taxable, s.rate, input.isInterState);
    const discountAll = s.ruleDiscount.plus(s.manual).plus(share);
    return {
      listPrice: toMoney(s.list),
      unitPrice: toMoney(s.unitPrice),
      quantity: s.qty.toString(),
      costPrice: toMoney(s.cost),
      grossAmount: toMoney(s.gross),
      ruleDiscount: toMoney(s.ruleDiscount),
      discountType: s.dType,
      discountValue: s.dValue.toString(),
      discountAmount: toMoney(s.manual),
      quoteDiscountShare: toMoney(share),
      taxableAmount: toMoney(taxable),
      taxRate: s.rate.toString(),
      cgst: toMoney(t.cgst),
      sgst: toMoney(t.sgst),
      igst: toMoney(t.igst),
      taxAmount: toMoney(t.total),
      lineTotal: toMoney(taxable.plus(t.total)),
      lineDiscountPercent: pct(discountAll, s.gross).toString(),
      appliedRules: s.applied,
      isOptional: s.optional,
    };
  });

  const charges: ChargeResult[] = (input.charges ?? []).map((c, i) => {
    const amount = r2(nonNegative(`Charge ${i + 1} amount`, c.amount));
    const rate = nonNegative(`Charge ${i + 1} GST rate`, c.taxRate, HUNDRED);
    const t = gst(amount, rate, input.isInterState);
    return { ...c, amount: toMoney(amount), taxRate: rate.toString(), taxAmount: toMoney(t.total), cgst: toMoney(t.cgst), sgst: toMoney(t.sgst), igst: toMoney(t.igst) };
  });

  const inc = lines.filter((l) => !l.isOptional);
  const add = (xs: string[]) => xs.reduce((a, x) => a.plus(D(x)), ZERO);
  const subtotal = add(inc.map((l) => l.grossAmount));
  const ruleDiscountTotal = add(inc.map((l) => l.ruleDiscount));
  const lineDiscountTotal = add(inc.map((l) => l.discountAmount));
  const itemsTaxable = add(inc.map((l) => l.taxableAmount));
  const chargesTotal = add(charges.map((c) => c.amount));
  const cgst = add([...inc.map((l) => l.cgst), ...charges.map((c) => c.cgst)]);
  const sgst = add([...inc.map((l) => l.sgst), ...charges.map((c) => c.sgst)]);
  const igst = add([...inc.map((l) => l.igst), ...charges.map((c) => c.igst)]);
  const taxTotal = cgst.plus(sgst).plus(igst);
  const beforeRound = itemsTaxable.plus(chargesTotal).plus(taxTotal);
  const grandTotal = input.roundOff ? beforeRound.toDecimalPlaces(0, Decimal.ROUND_HALF_UP) : beforeRound;
  const costTotal = r2(inc.reduce((a, l) => a.plus(D(l.costPrice).times(D(l.quantity))), ZERO));
  const grossProfit = itemsTaxable.minus(costTotal);
  const marginPercent = itemsTaxable.isZero() ? null : pct(grossProfit, itemsTaxable);
  const discountTotal = ruleDiscountTotal.plus(lineDiscountTotal).plus(quoteDiscount);
  const maxLine = inc.reduce((m, l) => (D(l.lineDiscountPercent).gt(m) ? D(l.lineDiscountPercent) : m), ZERO);

  if (input.minimumMarginPercent && marginPercent && costTotal.gt(0) && marginPercent.lt(D(input.minimumMarginPercent))) {
    warnings.push(`Gross margin ${marginPercent.toDecimalPlaces(1).toString()}% is below the minimum of ${D(input.minimumMarginPercent).toString()}%`);
  }

  return {
    lines,
    charges,
    subtotal: toMoney(subtotal),
    ruleDiscountTotal: toMoney(ruleDiscountTotal),
    lineDiscountTotal: toMoney(lineDiscountTotal),
    quoteDiscount: toMoney(quoteDiscount),
    discountTotal: toMoney(discountTotal),
    chargesTotal: toMoney(chargesTotal),
    taxableTotal: toMoney(itemsTaxable.plus(chargesTotal)),
    cgstTotal: toMoney(cgst),
    sgstTotal: toMoney(sgst),
    igstTotal: toMoney(igst),
    taxTotal: toMoney(taxTotal),
    roundOff: toMoney(grandTotal.minus(beforeRound)),
    grandTotal: toMoney(grandTotal),
    costTotal: toMoney(costTotal),
    grossProfit: toMoney(grossProfit),
    marginPercent: marginPercent ? marginPercent.toString() : null,
    effectiveDiscountPercent: pct(discountTotal, subtotal).toString(),
    maxLineDiscountPercent: maxLine.toString(),
    optionalTotal: toMoney(add(lines.filter((l) => l.isOptional).map((l) => l.lineTotal))),
    warnings,
  };
}
