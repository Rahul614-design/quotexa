export const QUOTATION_STATUSES = ["draft", "pending_approval", "approved", "sent", "viewed", "accepted", "rejected", "expired", "cancelled"] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

type Tone = "neutral" | "info" | "success" | "warning" | "danger";

export const QUOTATION_STATUS_META: Record<QuotationStatus, { label: string; tone: Tone; color: string }> = {
  draft: { label: "Draft", tone: "neutral", color: "#94A3B8" },
  pending_approval: { label: "Pending approval", tone: "warning", color: "#D97706" },
  approved: { label: "Approved", tone: "info", color: "#0EA5E9" },
  sent: { label: "Sent", tone: "info", color: "#2563EB" },
  viewed: { label: "Viewed", tone: "info", color: "#6366F1" },
  accepted: { label: "Accepted", tone: "success", color: "#059669" },
  rejected: { label: "Rejected", tone: "danger", color: "#DC2626" },
  expired: { label: "Expired", tone: "warning", color: "#A16207" },
  cancelled: { label: "Cancelled", tone: "neutral", color: "#64748B" },
};

export const PAYMENT_STATUS_META: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "warning" },
  captured: { label: "Received", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  refunded: { label: "Refunded", tone: "neutral" },
  void: { label: "Void", tone: "neutral" },
};

export const PAYMENT_MODE_LABELS: Record<string, string> = {
  cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", cheque: "Cheque", card: "Card", razorpay: "Razorpay", other: "Other",
};
