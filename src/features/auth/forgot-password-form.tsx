"use client";


import { Input } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { requestPasswordReset } from "@/server/actions/auth";

export function ForgotPasswordForm() {
  const [state, action, , actionOnReset] = useFormAction(requestPasswordReset, null);
  if (state?.ok) return <FormMessage state={state} />;
  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <Field label="Email" htmlFor="email" error={fieldError(state, "email")}>
        <Input {...a11y("email", fieldError(state, "email"))} type="email" autoComplete="email" required />
      </Field>
      <SubmitButton size="lg" pendingLabel="Sending…">Send reset link</SubmitButton>
    </form>
  );
}
