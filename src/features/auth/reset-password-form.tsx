"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton, a11y, fieldError } from "@/components/forms/form-parts";
import { updatePassword } from "@/server/actions/auth";

export function ResetPasswordForm() {
  const [state, action] = useActionState(updatePassword, null);
  const err = (n: string) => fieldError(state, n);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <Field label="New password" htmlFor="password" error={err("password")} hint="At least 8 characters, with a letter and a number.">
        <Input {...a11y("password", err("password"))} type="password" autoComplete="new-password" required />
      </Field>
      <Field label="Confirm new password" htmlFor="confirmPassword" error={err("confirmPassword")}>
        <Input {...a11y("confirmPassword", err("confirmPassword"))} type="password" autoComplete="new-password" required />
      </Field>
      <SubmitButton size="lg" pendingLabel="Saving…">Save new password</SubmitButton>
    </form>
  );
}
