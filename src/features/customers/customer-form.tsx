"use client";

import { useState } from "react";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { INDIAN_STATES } from "@/lib/india";
import type { Address } from "@/lib/validation/customer";
import { createCustomer, updateCustomer } from "@/server/actions/customers";

export type CustomerFormValues = {
  id?: string;
  type: "individual" | "business";
  name: string;
  company_name: string | null;
  email: string | null;
  phone: string | null;
  gstin: string | null;
  notes: string | null;
  assigned_to: string | null;
  status: "active" | "inactive";
  billing_address: Partial<Address>;
  shipping_address: Partial<Address>;
};

type Member = { id: string; name: string };

function AddressFields({ prefix, value, err }: { prefix: "billing" | "shipping"; value: Partial<Address>; err: (n: string) => string | undefined }) {
  const n = (f: string) => `${prefix}${f}`;
  return (
    <div className="grid gap-3">
      <Field label="Address line 1" htmlFor={n("Line1")} error={err(n("Line1"))} optional>
        <Input {...a11y(n("Line1"), err(n("Line1")))} defaultValue={value.line1 ?? ""} />
      </Field>
      <Field label="Address line 2" htmlFor={n("Line2")} optional>
        <Input {...a11y(n("Line2"))} defaultValue={value.line2 ?? ""} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="City" htmlFor={n("City")} optional><Input {...a11y(n("City"))} defaultValue={value.city ?? ""} /></Field>
        <Field label="State" htmlFor={n("State")} error={err(n("State"))} optional>
          <NativeSelect {...a11y(n("State"), err(n("State")))} defaultValue={value.state_code ?? ""}>
            <option value="">Select state</option>
            {INDIAN_STATES.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
          </NativeSelect>
        </Field>
        <Field label="PIN code" htmlFor={n("Postal")} error={err(n("Postal"))} optional>
          <Input {...a11y(n("Postal"), err(n("Postal")))} defaultValue={value.postal_code ?? ""} inputMode="numeric" maxLength={6} />
        </Field>
      </div>
    </div>
  );
}

export function CustomerForm({ initial, members, canAssign }: { initial?: CustomerFormValues; members: Member[]; canAssign: boolean }) {
  const [state, action, , actionOnReset] = useFormAction(initial?.id ? updateCustomer : createCustomer, null);
  const err = (n: string) => fieldError(state, n);
  const [type, setType] = useState(initial?.type ?? "business");
  const sameInitially = !initial || JSON.stringify(initial.billing_address) === JSON.stringify(initial.shipping_address);
  const [same, setSame] = useState(sameInitially);

  return (
    <form action={action} onReset={actionOnReset} className="grid gap-6" noValidate>
      <FormMessage state={state} />
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <Card>
        <CardHeader><CardTitle>Customer details</CardTitle></CardHeader>
        <CardContent className="grid gap-4">
          <fieldset className="flex gap-2">
            <legend className="sr-only">Customer type</legend>
            {(["business", "individual"] as const).map((t) => (
              <label key={t} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
                <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} className="accent-brand-600" />
                {t === "business" ? "Business" : "Individual"}
              </label>
            ))}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={type === "business" ? "Contact person" : "Full name"} htmlFor="name" error={err("name")}>
              <Input {...a11y("name", err("name"))} defaultValue={initial?.name ?? ""} required />
            </Field>
            {type === "business" && (
              <Field label="Company name" htmlFor="companyName" error={err("companyName")} optional>
                <Input {...a11y("companyName", err("companyName"))} defaultValue={initial?.company_name ?? ""} />
              </Field>
            )}
            <Field label="Email" htmlFor="email" error={err("email")} optional>
              <Input {...a11y("email", err("email"))} type="email" defaultValue={initial?.email ?? ""} />
            </Field>
            <Field label="Phone" htmlFor="phone" error={err("phone")} optional>
              <Input {...a11y("phone", err("phone"))} type="tel" defaultValue={initial?.phone ?? ""} placeholder="+91 98765 43210" />
            </Field>
            <Field label="GSTIN" htmlFor="gstin" error={err("gstin")} optional>
              <Input {...a11y("gstin", err("gstin"))} defaultValue={initial?.gstin ?? ""} maxLength={15} className="uppercase" />
            </Field>
            <Field label="Status" htmlFor="status">
              <NativeSelect {...a11y("status")} defaultValue={initial?.status ?? "active"}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </NativeSelect>
            </Field>
            {canAssign && (
              <Field label="Assigned sales executive" htmlFor="assignedTo" error={err("assignedTo")} optional>
                <NativeSelect {...a11y("assignedTo", err("assignedTo"))} defaultValue={initial?.assigned_to ?? ""}>
                  <option value="">Unassigned</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </NativeSelect>
              </Field>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Billing address</CardTitle></CardHeader>
        <CardContent><AddressFields prefix="billing" value={initial?.billing_address ?? {}} err={err} /></CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Shipping / site address</CardTitle>
          <label className="flex items-center gap-2 text-sm text-ink-muted">
            <input type="checkbox" name="sameAsBilling" checked={same} onChange={(e) => setSame(e.target.checked)} className="accent-brand-600" />
            Same as billing
          </label>
        </CardHeader>
        {!same && <CardContent><AddressFields prefix="shipping" value={initial?.shipping_address ?? {}} err={err} /></CardContent>}
      </Card>

      <Card>
        <CardHeader><CardTitle>Notes</CardTitle></CardHeader>
        <CardContent>
          <Textarea name="notes" aria-label="Notes" defaultValue={initial?.notes ?? ""} placeholder="Internal notes about this customer (not shown on quotations)" />
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        <SubmitButton pendingLabel="Saving…">{initial?.id ? "Save changes" : "Create customer"}</SubmitButton>
      </div>
    </form>
  );
}
