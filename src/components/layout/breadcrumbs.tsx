"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { ROUTE_LABELS } from "./nav-config";

export function Breadcrumbs() {
  const segments = usePathname().split("/").filter(Boolean);
  if (segments.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex items-center gap-1 truncate text-sm">
        {segments.map((seg, i) => {
          const href = "/" + segments.slice(0, i + 1).join("/");
          const label = ROUTE_LABELS[seg] ?? (/^[0-9a-f-]{36}$/.test(seg) ? "Details" : decodeURIComponent(seg));
          const last = i === segments.length - 1;
          const linkable = !last && seg !== "settings";
          return (
            <li key={href} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="size-3.5 text-ink-subtle" aria-hidden />}
              {last ? (
                <span aria-current="page" className="font-medium text-ink">{label}</span>
              ) : linkable ? (
                <Link href={href} className="text-ink-muted hover:text-ink">{label}</Link>
              ) : (
                <span className="text-ink-muted">{label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
