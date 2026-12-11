"use client";


import { FormMessage, SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { acceptInvitation } from "@/server/actions/team";

export function AcceptInvitationForm({ token }: { token: string }) {
  const [state, action, , actionOnReset] = useFormAction(acceptInvitation, null);
  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col gap-3">
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <SubmitButton size="lg" pendingLabel="Joining…">Accept and join</SubmitButton>
    </form>
  );
}
