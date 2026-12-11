"use client";

import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Put inside a <Link>: shows a small spinner while that link's page is loading. */
export function LinkPending({ className }: { className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <Loader2 className={cn("ml-auto size-3.5 shrink-0 animate-spin opacity-80", className)} aria-label="Loading" /> : null;
}
