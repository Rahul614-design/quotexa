import { cn } from "@/lib/utils";

/** Quotexa wordmark: a "Q" monogram built from a quote mark and an arrow (quotation → conversion). */
export function Logo({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight", inverted ? "text-white" : "text-navy-900", className)}>
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="8" className={inverted ? "fill-white/10" : "fill-navy-900"} />
        <circle cx="15" cy="15" r="7.5" fill="none" stroke="#fff" strokeWidth="2.6" />
        <path d="M18.5 18.5 24 24" stroke="#3B82F6" strokeWidth="2.8" strokeLinecap="round" />
      </svg>
      <span className="text-lg">Quotexa</span>
    </span>
  );
}
