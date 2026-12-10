import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Server-rendered pagination that keeps the other query parameters. */
export function Pagination({ page, pageSize, total, basePath, params }: { page: number; pageSize: number; total: number; basePath: string; params: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v && k !== "page") sp.set(k, v);
    if (p > 1) sp.set("page", String(p));
    const qs = sp.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const btn = "inline-flex size-8 items-center justify-center rounded-lg border border-line bg-white text-ink-muted hover:bg-canvas";
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line px-4 py-3 text-sm text-ink-muted">
      <span className="tabular">{total === 0 ? "No results" : `${from.toLocaleString("en-IN")}–${to.toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")}`}</span>
      <div className="flex items-center gap-2">
        {page > 1 ? <Link className={btn} href={href(page - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></Link> : <span className={cn(btn, "opacity-40")} aria-hidden><ChevronLeft className="size-4" /></span>}
        <span className="tabular">Page {page} of {pages}</span>
        {page < pages ? <Link className={btn} href={href(page + 1)} aria-label="Next page"><ChevronRight className="size-4" /></Link> : <span className={cn(btn, "opacity-40")} aria-hidden><ChevronRight className="size-4" /></span>}
      </div>
    </div>
  );
}

export function parsePage(raw: string | undefined) {
  const n = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(n) && n > 0 && n < 100000 ? n : 1;
}
