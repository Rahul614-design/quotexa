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
