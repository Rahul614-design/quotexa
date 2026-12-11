"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { startNavProgress } from "@/components/motion/nav-progress";
import { useEffect, useState, useTransition } from "react";
import { Search, X } from "lucide-react";
import { Input, NativeSelect } from "@/components/ui/input";
import { cn } from "@/lib/utils";

function useSetParam() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const set = (updates: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v === null || v === "") sp.delete(k);
      else sp.set(k, v);
    }
    sp.delete("page");
    if (sp.toString() !== params.toString()) startNavProgress();
    startTransition(() => router.replace(`${pathname}${sp.size ? `?${sp}` : ""}`, { scroll: false }));
  };
  return { set, params, pending };
}

/** Search box that updates ?q= after the user stops typing. */
export function SearchBox({ placeholder = "Search…", className }: { placeholder?: string; className?: string }) {
  const { set, params, pending } = useSetParam();
  const current = params.get("q") ?? "";
  const [value, setValue] = useState(current);
  useEffect(() => {
    if (value === current) return;
    const t = setTimeout(() => set({ q: value.trim() || null }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-subtle" aria-hidden />
      <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} aria-label={placeholder} className={cn("pl-9 pr-8", pending && "opacity-70")} type="search" />
      {value && (
        <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-subtle hover:text-ink" aria-label="Clear search" onClick={() => { setValue(""); set({ q: null }); }}>
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** A select bound to one query parameter. */
export function FilterSelect({ name, label, options, className, allLabel }: { name: string; label: string; options: { value: string; label: string }[]; className?: string; allLabel?: string }) {
  const { set, params } = useSetParam();
  return (
    <NativeSelect aria-label={label} value={params.get(name) ?? ""} onChange={(e) => set({ [name]: e.target.value || null })} className={cn("w-auto min-w-36", className)}>
      <option value="">{allLabel ?? `${label}: All`}</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </NativeSelect>
  );
}
