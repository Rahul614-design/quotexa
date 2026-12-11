"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { startNavProgress } from "@/components/motion/nav-progress";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { DATE_PRESETS } from "@/lib/dates";
import { cn } from "@/lib/utils";

/** Date range control bound to ?range=, ?from= and ?to=. */
export function DateRangeFilter({ preset, from, to }: { preset: string; from: string; to: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [custom, setCustom] = useState(preset === "custom");
  const [range, setRange] = useState({ from, to });

  const go = (updates: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    if (sp.toString() !== params.toString()) startNavProgress();
    startTransition(() => router.replace(`${pathname}${sp.size ? `?${sp}` : ""}`, { scroll: false }));
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-2", pending && "opacity-70")}>
      <NativeSelect
        aria-label="Date range"
        className="w-auto min-w-40"
        value={custom ? "custom" : preset}
        onChange={(e) => {
          if (e.target.value === "custom") return setCustom(true);
          setCustom(false);
          go({ range: e.target.value, from: null, to: null });
        }}
      >
        {DATE_PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </NativeSelect>
      {custom && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (range.from && range.to && range.from <= range.to) go({ range: "custom", from: range.from, to: range.to });
          }}
        >
          <Input type="date" aria-label="From" value={range.from} max={range.to || undefined} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} className="w-auto" required />
          <span className="text-sm text-ink-muted">to</span>
          <Input type="date" aria-label="To" value={range.to} min={range.from || undefined} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} className="w-auto" required />
          <Button type="submit" size="sm" variant="secondary">Apply</Button>
        </form>
      )}
    </div>
  );
}
