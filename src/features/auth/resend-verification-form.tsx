"use client";

import { useActionState } from "react";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton } from "@/components/forms/form-parts";
import { resendVerification } from "@/server/actions/auth";

export function ResendVerificationForm({ email }: { email?: string }) {
  const [state, action] = useActionState(resendVerification, null);
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <FormMessage state={state} />
      {email ? <input type="hidden" name="email" value={email} /> : <Input name="email" type="email" placeholder="you@company.com" aria-label="Email" required />}
      <SubmitButton variant="secondary" pendingLabel="Sending…">Resend verification email</SubmitButton>
    </form>
  );
}
