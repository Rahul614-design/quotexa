import { z } from "zod";
import { optionalText } from "./common";

const on = z.literal("on").optional().transform((v) => v === "on");

export const quotationSettingsSchema = z.object({
  quotationPrefix: z.string().trim().regex(/^[A-Za-z0-9/-]{0,12}$/, "Use up to 12 letters, digits, / or -"),
  quotationNumberFormat: z.string().trim().max(60).refine((v) => v.includes("{seq}"), "The format must contain {seq}").refine((v) => /^[A-Za-z0-9/{}_ -]+$/.test(v), "Use letters, digits, / - _ and the tokens only"),
  quotationSeqPadding: z.coerce.number().int().min(1).max(8),
  nextQuotationNumber: z.coerce.number().int().min(1).max(99999999).optional(),
  allowManualNumbering: on,
  defaultValidityDays: z.coerce.number().int().min(1, "At least 1 day").max(365, "At most 365 days"),
  defaultTerms: optionalText(5000),
  defaultPaymentTerms: optionalText(2000),
  pricesIncludeTax: on,
  roundOffTotal: on,
  defaultTaxRate: z.string().trim().regex(/^(100|\d{1,2}(\.\d{1,3})?)$/, "Enter a GST rate between 0 and 100"),
  minimumMarginPercent: z.string().trim().regex(/^-?\d{1,2}(\.\d{1,3})?$|^$/, "Enter a percentage, e.g. 15").transform((v) => (v === "" ? null : v)),
  brandColor: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/, "Use a colour like #2563EB"),
  signatureLabel: z.string().trim().min(1).max(80),
});
