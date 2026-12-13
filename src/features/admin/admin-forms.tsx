"use client";

import { useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { ALL_FEATURE_KEYS, PLAN_LIMITS, SUBSCRIPTION_STATUS_LABELS } from "@/lib/plans";
import { createAnnouncement, endAnnouncement, savePlan, setOrganizationStatus, updateOrganizationSubscription } from "@/server/actions/admin";

export function OrgStatusControl({ organizationId, status }: { organizationId: string; status: string }) {
  return status === "active" ? (
    <ConfirmAction action={setOrganizationStatus} fields={{ organizationId, status: "suspended" }} label="Suspend" variant="danger" confirmLabel="Suspend" title="Suspend this organization?" description="Its members are signed out of it and its customer links stop working until you reactivate it. No data is deleted.">
      <Field label="Reason" htmlFor="suspend-reason"><Input id="suspend-reason" name="reason" required minLength={3} maxLength={500} placeholder="e.g. Payment fraud reported" /></Field>
    </ConfirmAction>
  ) : (
    <ConfirmAction action={setOrganizationStatus} fields={{ organizationId, status: "active" }} label="Reactivate" variant="secondary" confirmVariant="primary" confirmLabel="Reactivate" title="Reactivate this organization?" description="Its members can use it again straight away." />
  );
}

export function SubscriptionForm({ organizationId, plans, current }: { organizationId: string; plans: { id: string; name: string }[]; current: { planId: string; status: string; trialEndsAt: string; periodEnd: string } }) {
  const [state, action, , actionOnReset] = useFormAction(updateOrganizationSubscription, null);
  return (
    <form action={action} onReset={actionOnReset} className="grid gap-3">
      <input type="hidden" name="organizationId" value={organizationId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Plan" htmlFor="planId"><NativeSelect {...a11y("planId")} defaultValue={current.planId}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</NativeSelect></Field>
        <Field label="Status" htmlFor="status"><NativeSelect {...a11y("status")} defaultValue={current.status}>{Object.entries(SUBSCRIPTION_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</NativeSelect></Field>
        <Field label="Trial ends" htmlFor="trialEndsAt" optional><Input {...a11y("trialEndsAt")} type="date" defaultValue={current.trialEndsAt} /></Field>
        <Field label="Paid until" htmlFor="periodEnd" optional><Input {...a11y("periodEnd")} type="date" defaultValue={current.periodEnd} /></Field>
      </div>
      {state && <FormMessage state={state} />}
      <div><SubmitButton size="sm" pendingLabel="Saving…">Save subscription</SubmitButton></div>
    </form>
  );
}

export type AdminPlan = {
  id: string; code: string; name: string; description: string | null; price_monthly: string; price_yearly: string; trial_days: number; sort_order: number;
  razorpay_plan_id_monthly: string | null; razorpay_plan_id_yearly: string | null; is_public: boolean; archived_at: string | null;
  limits: Record<string, number | null>; features: Record<string, boolean>;
};

const FEATURE_NAMES: Record<string, string> = {
  pdf_download: "PDF download", customer_portal: "Customer portal", advanced_pricing: "Pricing rules", approvals: "Approvals", follow_up_reminders: "Follow-up reminder emails",
  custom_branding: "Custom PDF colour", teams: "Teams (not built yet)", branches: "Branches (not built yet)", advanced_analytics: "Advanced reports", custom_roles: "Custom roles (not built yet)",
  api_access: "API access (not built yet)", whatsapp: "WhatsApp sending", priority_support: "Priority support",
};

export function PlanDialog({ plan }: { plan?: AdminPlan }) {
  const [open, setOpen] = useState(false);
  const [state, action, , actionOnReset] = useFormAction(savePlan, null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close after a successful save
  useEffect(() => { if (state?.ok) setOpen(false); }, [state]);
  const e = (n: string) => fieldError(state, n);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{plan ? <Button size="sm" variant="ghost"><Pencil className="size-4" /> Edit</Button> : <Button size="sm"><Plus className="size-4" /> New plan</Button>}</DialogTrigger>
      <DialogContent title={plan ? `Edit ${plan.name}` : "New plan"} description="Changes apply to every organization on this plan straight away." className="max-w-2xl">
        <form action={action} onReset={actionOnReset} className="grid gap-4">
          <input type="hidden" name="id" value={plan?.id ?? ""} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Name" htmlFor="p-name" error={e("name")}><Input id="p-name" name="name" defaultValue={plan?.name} required maxLength={80} /></Field>
            <Field label="Code" htmlFor="p-code" error={e("code")} hint="Used internally"><Input id="p-code" name="code" defaultValue={plan?.code} required pattern="[a-z0-9_]{2,40}" /></Field>
            <Field label="Order" htmlFor="p-sort" error={e("sortOrder")}><Input id="p-sort" name="sortOrder" type="number" min={0} max={1000} defaultValue={plan?.sort_order ?? 50} /></Field>
          </div>
          <Field label="Description" htmlFor="p-desc" optional><Textarea id="p-desc" name="description" rows={2} maxLength={500} defaultValue={plan?.description ?? ""} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Monthly price (₹)" htmlFor="p-pm" error={e("priceMonthly")}><Input id="p-pm" name="priceMonthly" inputMode="decimal" defaultValue={plan?.price_monthly ?? "0"} required /></Field>
            <Field label="Yearly price (₹)" htmlFor="p-py" error={e("priceYearly")}><Input id="p-py" name="priceYearly" inputMode="decimal" defaultValue={plan?.price_yearly ?? "0"} required /></Field>
            <Field label="Trial days" htmlFor="p-trial" error={e("trialDays")}><Input id="p-trial" name="trialDays" type="number" min={0} max={365} defaultValue={plan?.trial_days ?? 0} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Razorpay plan id (monthly)" htmlFor="p-rm" optional error={e("razorpayPlanIdMonthly")}><Input id="p-rm" name="razorpayPlanIdMonthly" defaultValue={plan?.razorpay_plan_id_monthly ?? ""} placeholder="plan_…" /></Field>
            <Field label="Razorpay plan id (yearly)" htmlFor="p-ry" optional error={e("razorpayPlanIdYearly")}><Input id="p-ry" name="razorpayPlanIdYearly" defaultValue={plan?.razorpay_plan_id_yearly ?? ""} placeholder="plan_…" /></Field>
          </div>
          <fieldset className="grid gap-3 sm:grid-cols-4">
            <legend className="mb-1 text-sm font-medium">Limits (blank = unlimited)</legend>
            {PLAN_LIMITS.map((l) => (
              <Field key={l.key} label={{ max_users: "Users", max_quotations_per_month: "Quotations / month", max_products: "Products", max_storage_mb: "Storage (MB)", max_whatsapp_per_month: "WhatsApp messages / month" }[l.key]!} htmlFor={`p-${l.key}`} error={e(`limit_${l.key}`)}>
                <Input id={`p-${l.key}`} name={`limit_${l.key}`} inputMode="numeric" defaultValue={plan?.limits?.[l.key] ?? ""} />
              </Field>
            ))}
          </fieldset>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-medium">Features</legend>
            {ALL_FEATURE_KEYS.map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" name={`feature_${k}`} defaultChecked={plan?.features?.[k] === true} className="size-4 accent-brand-600" />{FEATURE_NAMES[k]}</label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" name="isPublic" defaultChecked={plan?.is_public ?? true} className="size-4 accent-brand-600" /> Shown on the billing page</label>
            {plan && <label className="flex items-center gap-2"><input type="checkbox" name="archived" defaultChecked={Boolean(plan.archived_at)} className="size-4 accent-brand-600" /> Archived (no new sign-ups)</label>}
          </div>
          {state && !state.ok && <FormMessage state={state} />}
          <div className="flex justify-end"><SubmitButton pendingLabel="Saving…">Save plan</SubmitButton></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AnnouncementForm() {
  const [state, action, , actionOnReset] = useFormAction(createAnnouncement, null);
  const e = (n: string) => fieldError(state, n);
  return (
    <form action={action} onReset={actionOnReset} className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
        <Field label="Title" htmlFor="title" error={e("title")}><Input {...a11y("title", e("title"))} required maxLength={160} /></Field>
        <Field label="Level" htmlFor="level"><NativeSelect {...a11y("level")} defaultValue="info"><option value="info">Info</option><option value="warning">Warning</option><option value="critical">Critical</option></NativeSelect></Field>
      </div>
      <Field label="Message" htmlFor="body" error={e("body")}><Textarea {...a11y("body", e("body"))} rows={3} required maxLength={4000} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Starts (India time)" htmlFor="startsAt" optional hint="Blank = now"><Input {...a11y("startsAt")} type="datetime-local" /></Field>
        <Field label="Ends (India time)" htmlFor="endsAt" optional error={e("endsAt")} hint="Blank = until removed"><Input {...a11y("endsAt", e("endsAt"))} type="datetime-local" /></Field>
      </div>
      {state && <FormMessage state={state} />}
      <div><SubmitButton pendingLabel="Publishing…">Publish to all users</SubmitButton></div>
    </form>
  );
}

export function RemoveAnnouncement({ id }: { id: string }) {
  return <ConfirmAction action={endAnnouncement} fields={{ id }} label="Remove" variant="ghost" confirmLabel="Remove" title="Remove this announcement?" description="It disappears for everyone straight away." />;
}
