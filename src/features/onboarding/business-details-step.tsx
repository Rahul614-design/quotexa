"use client";


import { Input } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { saveBusinessDetails } from "@/server/actions/organization";
import type { OnboardingOrg } from "./steps";

export function BusinessDetailsStep({ org, creating, returnTo }: { org: OnboardingOrg | null; creating: boolean; returnTo?: "settings" }) {
  const [state, action, , actionOnReset] = useFormAction(saveBusinessDetails, null);
  const err = (n: string) => fieldError(state, n);
  const d = creating ? null : org;
  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <input type="hidden" name="mode" value={creating ? "create" : "update"} />
      {returnTo && <input type="hidden" name="return" value={returnTo} />}
      <Field label="Business name" htmlFor="name" error={err("name")} hint="This appears on your quotations.">
        <Input {...a11y("name", err("name"))} defaultValue={d?.name ?? ""} placeholder="e.g. Sharma Interiors" required autoFocus={!returnTo} />
      </Field>
      <Field label="Registered (legal) name" htmlFor="legalName" error={err("legalName")} optional hint="If different, e.g. Sharma Interiors Private Limited">
        <Input {...a11y("legalName", err("legalName"))} defaultValue={d?.legal_name ?? ""} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Business email" htmlFor="email" error={err("email")} optional>
          <Input {...a11y("email", err("email"))} type="email" defaultValue={d?.email ?? ""} />
        </Field>
        <Field label="Phone" htmlFor="phone" error={err("phone")} optional>
          <Input {...a11y("phone", err("phone"))} type="tel" defaultValue={d?.phone ?? ""} placeholder="+91 98765 43210" />
        </Field>
      </div>
      <Field label="Website" htmlFor="website" error={err("website")} optional>
        <Input {...a11y("website", err("website"))} defaultValue={d?.website ?? ""} placeholder="www.example.com" />
      </Field>
      <div className="flex justify-end pt-2">
        <SubmitButton pendingLabel="Saving…">{returnTo ? "Save changes" : "Save and continue"}</SubmitButton>
      </div>
    </form>
  );
}
