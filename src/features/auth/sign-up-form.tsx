"use client";


import { Input } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { signUp } from "@/server/actions/auth";

export function SignUpForm({ invite, defaultEmail }: { invite?: string; defaultEmail?: string }) {
  const [state, action, , actionOnReset] = useFormAction(signUp, null);
  const err = (n: string) => fieldError(state, n);
  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      {invite && <input type="hidden" name="invite" value={invite} />}
      <Field label="Full name" htmlFor="fullName" error={err("fullName")}>
        <Input {...a11y("fullName", err("fullName"))} autoComplete="name" required />
      </Field>
      <Field label="Work email" htmlFor="email" error={err("email")}>
        <Input {...a11y("email", err("email"))} type="email" autoComplete="email" defaultValue={defaultEmail} readOnly={Boolean(invite && defaultEmail)} required />
      </Field>
      <Field label="Password" htmlFor="password" error={err("password")} hint="At least 8 characters, with a letter and a number.">
        <Input {...a11y("password", err("password"))} type="password" autoComplete="new-password" required />
      </Field>
      <label className="flex items-start gap-2 text-sm text-ink-muted">
        <input type="checkbox" name="acceptTerms" className="mt-0.5 size-4 rounded border-line accent-brand-600" required />
        <span>I agree to the Terms of Service and Privacy Policy.</span>
      </label>
      {err("acceptTerms") && <p className="-mt-2 text-xs text-red-600">{err("acceptTerms")}</p>}
      <SubmitButton size="lg" pendingLabel="Creating account…">Create account</SubmitButton>
    </form>
  );
}
