"use client";


import { Input, NativeSelect } from "@/components/ui/input";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { INDIAN_STATES } from "@/lib/india";
import { saveAddress } from "@/server/actions/organization";
import type { OnboardingOrg } from "./steps";

export function AddressStep({ org, returnTo }: { org: OnboardingOrg; returnTo?: "settings" }) {
  const [state, action, , actionOnReset] = useFormAction(saveAddress, null);
  const err = (n: string) => fieldError(state, n);
  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      {returnTo && <input type="hidden" name="return" value={returnTo} />}
      <Field label="Address line 1" htmlFor="addressLine1" error={err("addressLine1")}>
        <Input {...a11y("addressLine1", err("addressLine1"))} defaultValue={org.address_line1 ?? ""} autoComplete="address-line1" required />
      </Field>
      <Field label="Address line 2" htmlFor="addressLine2" error={err("addressLine2")} optional>
        <Input {...a11y("addressLine2", err("addressLine2"))} defaultValue={org.address_line2 ?? ""} autoComplete="address-line2" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="City" htmlFor="city" error={err("city")}>
          <Input {...a11y("city", err("city"))} defaultValue={org.city ?? ""} autoComplete="address-level2" required />
        </Field>
        <Field label="State" htmlFor="stateCode" error={err("stateCode")}>
          <NativeSelect {...a11y("stateCode", err("stateCode"))} defaultValue={org.state_code ?? ""} required>
            <option value="" disabled>Select state</option>
            {INDIAN_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </NativeSelect>
        </Field>
        <Field label="PIN code" htmlFor="postalCode" error={err("postalCode")}>
          <Input {...a11y("postalCode", err("postalCode"))} defaultValue={org.postal_code ?? ""} inputMode="numeric" maxLength={6} autoComplete="postal-code" required />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="GSTIN" htmlFor="gstin" error={err("gstin")} optional hint="15 characters, e.g. 27ABCDE1234F1Z5">
          <Input {...a11y("gstin", err("gstin"))} defaultValue={org.gstin ?? ""} maxLength={15} className="uppercase" />
        </Field>
        <Field label="PAN" htmlFor="pan" error={err("pan")} optional>
          <Input {...a11y("pan", err("pan"))} defaultValue={org.pan ?? ""} maxLength={10} className="uppercase" />
        </Field>
      </div>
      <p className="text-xs text-ink-subtle">Your state decides whether quotations show CGST + SGST or IGST.</p>
      <div className="flex justify-end pt-2">
        <SubmitButton pendingLabel="Saving…">{returnTo ? "Save changes" : "Save and continue"}</SubmitButton>
      </div>
    </form>
  );
}
