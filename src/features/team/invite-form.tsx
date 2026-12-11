"use client";

import { useEffect, useRef } from "react";
import { Input, NativeSelect } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { ROLE_LABELS, type OrgRole } from "@/lib/permissions";
import { inviteMember } from "@/server/actions/team";
import { ShareLink } from "./share-link";

export function InviteForm({ assignable }: { assignable: OrgRole[] }) {
  const [state, action, , actionOnReset] = useFormAction(inviteMember, null);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);
  const err = (n: string) => fieldError(state, n);
  return (
    <form ref={formRef} action={action} onReset={actionOnReset} className="flex flex-col gap-3" noValidate>
      <FormMessage state={state} />
      {state?.ok && state.data.shareUrl && <ShareLink url={state.data.shareUrl} />}
      <div className="grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end">
        <Field label="Email address" htmlFor="email" error={err("email")}>
          <Input {...a11y("email", err("email"))} type="email" placeholder="colleague@company.com" required />
        </Field>
        <Field label="Role" htmlFor="role" error={err("role")}>
          <NativeSelect {...a11y("role", err("role"))} defaultValue={assignable.includes("sales_executive") ? "sales_executive" : assignable[0]}>
            {assignable.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </NativeSelect>
        </Field>
        <SubmitButton pendingLabel="Sending…" className={err("email") || err("role") ? "sm:mb-5" : undefined}>Send invitation</SubmitButton>
      </div>
    </form>
  );
}
