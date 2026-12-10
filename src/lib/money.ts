import Decimal from "decimal.js";

/**
 * Money helpers. All arithmetic uses decimal.js; amounts cross boundaries
 * (database, forms, JSON) as strings such as "12500.50", never as floats.
 */
Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type DecimalInput = Decimal.Value | null | undefined;

export const D = (v: DecimalInput) => new Decimal(v === null || v === undefined || v === "" ? 0 : v);

/** Rounds to paise (2 decimals), half-up, and returns a string for storage. */
export const toMoney = (v: DecimalInput) => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);

export const sum = (values: DecimalInput[]) => values.reduce<Decimal>((acc, v) => acc.plus(D(v)), new Decimal(0));

const inrFormatter = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inrCompact = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 });
const numberFormatter = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });

/** ₹1,25,000.00 (Indian digit grouping). */
export const formatINR = (v: DecimalInput) => inrFormatter.format(D(v).toNumber());
/** ₹1.3L style for charts and tiles. */
export const formatINRCompact = (v: DecimalInput) => inrCompact.format(D(v).toNumber());
export const formatQty = (v: DecimalInput) => numberFormatter.format(D(v).toNumber());
export const formatPercent = (v: DecimalInput, dp = 1) => `${D(v).toDecimalPlaces(dp).toString()}%`;

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const rest = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? ` ${ONES[r % 10]}` : ""}`;
  return [h ? `${ONES[h]} Hundred` : "", rest].filter(Boolean).join(" ");
}
/** Indian-system words for an integer: 1,25,000 -> "One Lakh Twenty Five Thousand". */
function indianWords(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  if (crore) parts.push(`${indianWords(crore)} Crore`);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5);
  if (lakh) parts.push(`${below1000(lakh)} Lakh`);
  n %= 1e5;
  const thousand = Math.floor(n / 1000);
  if (thousand) parts.push(`${below1000(thousand)} Thousand`);
  n %= 1000;
  if (n) parts.push(below1000(n));
  return parts.join(" ");
}
/** "Rupees One Thousand One Hundred Eighty and Fifty Paise Only" for invoices and PDFs. */
export function amountInWordsINR(v: DecimalInput): string {
  const amount = D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const rupees = amount.floor().toNumber();
  const paise = amount.minus(amount.floor()).times(100).round().toNumber();
  return `Rupees ${indianWords(rupees)}${paise ? ` and ${below1000(paise)} Paise` : ""} Only`;
}
