/**
 * Who runs Quotexa, shown on the contact and legal pages and required by
 * Razorpay and Meta for verification. Set these in Vercel (they are public):
 *   NEXT_PUBLIC_SUPPORT_EMAIL     e.g. support@quotexa.in (must receive mail)
 *   NEXT_PUBLIC_COMPANY_NAME      the legal name of the business or proprietor
 *   NEXT_PUBLIC_COMPANY_ADDRESS   registered address, one line
 *   NEXT_PUBLIC_SUPPORT_PHONE     optional
 * Lines without a value are left out of the pages.
 */
export const company = {
  brand: "Quotexa",
  get supportEmail() {
    return process.env.NEXT_PUBLIC_SUPPORT_EMAIL || "support@quotexa.in";
  },
  get legalName() {
    return process.env.NEXT_PUBLIC_COMPANY_NAME || null;
  },
  get address() {
    return process.env.NEXT_PUBLIC_COMPANY_ADDRESS || null;
  },
  get phone() {
    return process.env.NEXT_PUBLIC_SUPPORT_PHONE || null;
  },
  /** "Quotexa", or "Quotexa (operated by <legal name>)" once the legal name is set. */
  get operator() {
    return this.legalName ? `${this.legalName}, operating Quotexa` : "Quotexa";
  },
};

/** Date the legal pages were last changed. Update it whenever their text changes. */
export const LEGAL_UPDATED = "2026-12-14";
