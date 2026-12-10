"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-20 text-center">
      <AlertTriangle className="size-8 text-amber-500" aria-hidden />
      <div>
        <h1 className="text-lg font-semibold text-navy-900">This page couldn’t load</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Please try again. If it keeps happening, contact support{error.digest ? ` with reference ${error.digest}` : ""}.
        </p>
      </div>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
