"use client";

import Link from "next/link";

import { Input } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { signIn } from "@/server/actions/auth";

export function SignInForm({ next, defaultEmail }: { next?: string; defaultEmail?: string }) {
  const [state, action, , actionOnReset] = useFormAction(signIn, null);
  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Email" htmlFor="email" error={fieldError(state, "email")}>
        <Input {...a11y("email", fieldError(state, "email"))} type="email" autoComplete="email" defaultValue={defaultEmail} required />
      </Field>
      <Field label="Password" htmlFor="password" error={fieldError(state, "password")}>
        <Input {...a11y("password", fieldError(state, "password"))} type="password" autoComplete="current-password" required />
      </Field>
      <div className="-mt-1 text-right">
        <Link href="/forgot-password" className="text-sm text-brand-600 hover:underline">Forgot password?</Link>
      </div>
      <SubmitButton size="lg" pendingLabel="Signing in…">Sign in</SubmitButton>
    </form>
  );
}
