/** How plan limits and features are described to customers. Only features the app has are listed. */
export const PLAN_LIMITS: { key: string; label: (n: number) => string; usageKey: string; unit?: string }[] = [
  { key: "max_users", label: (n) => `${n} team members`, usageKey: "users" },
  { key: "max_quotations_per_month", label: (n) => `${n.toLocaleString("en-IN")} quotations a month`, usageKey: "quotations_this_month" },
  { key: "max_products", label: (n) => `${n.toLocaleString("en-IN")} products`, usageKey: "products" },
  { key: "max_storage_mb", label: (n) => `${n >= 1000 ? `${n / 1000} GB` : `${n} MB`} storage`, usageKey: "storage_mb", unit: "MB" },
  { key: "max_whatsapp_per_month", label: (n) => `${n.toLocaleString("en-IN")} WhatsApp messages a month`, usageKey: "whatsapp_this_month" },
];

/** Short names for usage bars and the admin plan form. */
export const LIMIT_NAMES: Record<string, string> = {
  max_users: "Team members (incl. invites)",
  max_quotations_per_month: "Quotations this month",
  max_products: "Products",
  max_storage_mb: "Storage",
  max_whatsapp_per_month: "WhatsApp messages this month",
};

export const PLAN_FEATURES: { key: string; label: string }[] = [
  { key: "customer_portal", label: "Customer portal: view, accept, pay" },
  { key: "advanced_pricing", label: "Pricing rules and quantity breaks" },
  { key: "approvals", label: "Discount and margin approvals" },
  { key: "follow_up_reminders", label: "Follow-up reminder emails" },
  { key: "whatsapp", label: "Send quotes and payment links on WhatsApp" },
  { key: "custom_branding", label: "Your brand colour on PDFs" },
  { key: "advanced_analytics", label: "Profit and sales team reports" },
];

export const ALL_FEATURE_KEYS = ["pdf_download", "customer_portal", "advanced_pricing", "approvals", "follow_up_reminders", "custom_branding", "teams", "branches", "advanced_analytics", "custom_roles", "api_access", "whatsapp", "priority_support"] as const;

export const SUBSCRIPTION_STATUS_LABELS: Record<string, string> = {
  trialing: "Free trial",
  active: "Active",
  past_due: "Payment due",
  cancelled: "Cancelled",
  expired: "Expired",
};

export function describeLimits(limits: Record<string, unknown>): string[] {
  return PLAN_LIMITS.map((l) => {
    const n = limits[l.key];
    if (typeof n === "number") return n === 0 && l.key === "max_whatsapp_per_month" ? null : l.label(n);
    return l.key === "max_users" ? "Unlimited team members" : null;
  }).filter((x): x is string => Boolean(x));
}

export function describeFeatures(features: Record<string, unknown>): string[] {
  return PLAN_FEATURES.filter((f) => features[f.key] === true).map((f) => f.label);
}
