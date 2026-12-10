import { Badge } from "@/components/ui/badge";
import { QUOTATION_STATUS_META, type QuotationStatus } from "@/lib/status";

export function QuotationStatusBadge({ status }: { status: string }) {
  const meta = QUOTATION_STATUS_META[status as QuotationStatus] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}
