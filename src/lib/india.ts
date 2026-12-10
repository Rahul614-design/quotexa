/** Indian GST state codes, used for addresses and to decide CGST+SGST vs IGST. */
export const INDIAN_STATES: { code: string; name: string }[] = [
  { code: "35", name: "Andaman and Nicobar Islands" }, { code: "37", name: "Andhra Pradesh" },
  { code: "12", name: "Arunachal Pradesh" }, { code: "18", name: "Assam" }, { code: "10", name: "Bihar" },
  { code: "04", name: "Chandigarh" }, { code: "22", name: "Chhattisgarh" },
  { code: "26", name: "Dadra and Nagar Haveli and Daman and Diu" }, { code: "07", name: "Delhi" },
  { code: "30", name: "Goa" }, { code: "24", name: "Gujarat" }, { code: "06", name: "Haryana" },
  { code: "02", name: "Himachal Pradesh" }, { code: "01", name: "Jammu and Kashmir" }, { code: "20", name: "Jharkhand" },
  { code: "29", name: "Karnataka" }, { code: "32", name: "Kerala" }, { code: "38", name: "Ladakh" },
  { code: "31", name: "Lakshadweep" }, { code: "23", name: "Madhya Pradesh" }, { code: "27", name: "Maharashtra" },
  { code: "14", name: "Manipur" }, { code: "17", name: "Meghalaya" }, { code: "15", name: "Mizoram" },
  { code: "13", name: "Nagaland" }, { code: "21", name: "Odisha" }, { code: "34", name: "Puducherry" },
  { code: "03", name: "Punjab" }, { code: "08", name: "Rajasthan" }, { code: "11", name: "Sikkim" },
  { code: "33", name: "Tamil Nadu" }, { code: "36", name: "Telangana" }, { code: "16", name: "Tripura" },
  { code: "09", name: "Uttar Pradesh" }, { code: "05", name: "Uttarakhand" }, { code: "19", name: "West Bengal" },
  { code: "97", name: "Other Territory" },
];

export const stateName = (code: string | null | undefined) => INDIAN_STATES.find((s) => s.code === code)?.name ?? null;

const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Validates a GSTIN's format and its check digit (the 15th character),
 * which catches most typing mistakes before they reach a quotation.
 */
export function isValidGstin(raw: string): boolean {
  const gstin = raw.trim().toUpperCase();
  if (!GSTIN_PATTERN.test(gstin)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const value = GSTIN_CHARS.indexOf(gstin[i]);
    const product = value * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  const check = GSTIN_CHARS[(36 - (sum % 36)) % 36];
  return gstin[14] === check;
}

export const BUSINESS_CATEGORIES = [
  { value: "interior_design", label: "Interior design" },
  { value: "modular_kitchen", label: "Modular kitchens" },
  { value: "furniture", label: "Furniture manufacturing" },
  { value: "contractor", label: "Contractor / construction" },
  { value: "solar", label: "Solar installation" },
  { value: "manufacturing", label: "Manufacturing" },
  { value: "trading", label: "Trading / distribution" },
  { value: "services", label: "Professional services" },
  { value: "other", label: "Other" },
] as const;

export const COMMON_UNITS = ["nos", "pcs", "set", "sq ft", "sq m", "rft", "m", "kg", "kW", "hour", "day", "job", "lot"] as const;

export const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28] as const;
