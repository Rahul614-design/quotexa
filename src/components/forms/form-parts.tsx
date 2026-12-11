"use client";

import { useActionState, useCallback, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Label } from "@/components/ui/input";
import type { FormState } from "@/lib/action-result";
import { cn } from "@/lib/utils";

/**
 * useActionState for forms that keeps what the person typed when the action
 * fails. React resets a <form action> after every submission, which wiped
 * every field whenever validation failed. Pass the returned onReset to the
 * form: it cancels that reset when the result was an error, and lets it
 * happen after a success (so "add" forms still clear).
 */
export function useFormAction<S, P>(fn: (prev: Awaited<S>, payload: P) => S | Promise<S>, initial: Awaited<S>) {
  const failed = useRef(false);
  const [state, action, pending] = useActionState(async (prev: Awaited<S>, payload: P) => {
    const result = await fn(prev, payload);
    failed.current = !!result && typeof result === "object" && "ok" in result && (result as { ok: unknown }).ok === false;
    return result;
  }, initial);
  const onReset = useCallback((e: React.FormEvent<HTMLFormElement>) => {
    if (failed.current) e.preventDefault();
  }, []);
  return [state, action, pending, onReset] as const;
}

/** Submit button that disables itself and shows progress while the action runs. */
export function SubmitButton({ children, pendingLabel, ...props }: ButtonProps & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-disabled={pending} {...props}>
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}

/** Form-level success or error message from a server action. */
export function FormMessage({ state, className }: { state: FormState<unknown>; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // On long forms the message sits above the fields, out of view of the
  // button that was pressed, so bring it into view when it changes.
  useEffect(() => {
    if (state) ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [state]);
  if (!state || (state.ok && !state.message)) return null;
  return (
    <div ref={ref} className="scroll-mt-20">
      {state.ok ? <Alert tone="success" className={className}>{state.message}</Alert> : <Alert tone="error" className={className}>{state.error}</Alert>}
    </div>
  );
}

export function fieldError(state: FormState<unknown>, name: string): string | undefined {
  if (!state || state.ok) return undefined;
  return state.fieldErrors?.[name]?.[0];
}

/** Label + control + hint + error, with the accessibility wiring done once. */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  optional,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: React.ReactNode;
  error?: string;
  optional?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor}>
        {label}
        {optional && <span className="ml-1 font-normal text-ink-subtle">(optional)</span>}
      </Label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="animate-fade-in text-xs text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-xs text-ink-subtle">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Props to spread on an input so it is linked to its Field's error/hint. */
export function a11y(name: string, error?: string) {
  return {
    id: name,
    name,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${name}-error` : `${name}-hint`,
  } as const;
}
