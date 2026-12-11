"use client";

import { useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { Field, FormMessage, SubmitButton, fieldError, useFormAction } from "@/components/forms/form-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect } from "@/components/ui/input";
import { APPROVAL_CONDITIONS } from "@/lib/validation/rules";
import { deleteApprovalRule, deletePricingRule, saveApprovalRule, savePricingRule } from "@/server/actions/rules";

function useDialogForm(action: typeof saveApprovalRule) {
  const [open, setOpen] = useState(false);
  const [state, formAction, , formActionOnReset] = useFormAction(action, null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close after a successful submit
  useEffect(() => { if (state?.ok) setOpen(false); }, [state]);
  return { open, setOpen, state, formAction, formActionOnReset };
}

export type ApprovalRule = { id: string; name: string; condition_type: string; threshold: string; level: number; approver_role: string; mode: string; is_active: boolean };

export function ApprovalRuleDialog({ rule }: { rule?: ApprovalRule }) {
  const { open, setOpen, state, formAction, formActionOnReset } = useDialogForm(saveApprovalRule);
  const e = (n: string) => fieldError(state, n);
  const k = rule?.id ?? "new";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{rule ? <Button size="sm" variant="ghost"><Pencil className="size-4" /> Edit</Button> : <Button><Plus className="size-4" /> New rule</Button>}</DialogTrigger>
      <DialogContent title={rule ? "Edit approval rule" : "New approval rule"} description="When a quotation meets the condition, it must be approved before it can be sent.">
        <form action={formAction} onReset={formActionOnReset} className="grid gap-4">
          {rule && <input type="hidden" name="id" value={rule.id} />}
          <Field label="Name" htmlFor={`n-${k}`} error={e("name")}><Input id={`n-${k}`} name="name" defaultValue={rule?.name ?? ""} placeholder="e.g. Big discounts need a manager" required /></Field>
          <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
            <Field label="When" htmlFor={`c-${k}`}><NativeSelect id={`c-${k}`} name="conditionType" defaultValue={rule?.condition_type ?? "discount_percent_above"}>{APPROVAL_CONDITIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</NativeSelect></Field>
            <Field label="Value" htmlFor={`t-${k}`} error={e("threshold")}><Input id={`t-${k}`} name="threshold" defaultValue={rule ? String(Number(rule.threshold)) : "10"} inputMode="decimal" required /></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Approved by" htmlFor={`r-${k}`}><NativeSelect id={`r-${k}`} name="approverRole" defaultValue={rule?.approver_role ?? "manager"}><option value="manager">Manager or above</option><option value="admin">Admin or owner</option><option value="owner">Owner</option></NativeSelect></Field>
            <Field label="Level" htmlFor={`l-${k}`} hint="Lower levels go first"><Input id={`l-${k}`} name="level" type="number" min={1} max={10} defaultValue={rule?.level ?? 1} /></Field>
            <Field label="Order" htmlFor={`m-${k}`}><NativeSelect id={`m-${k}`} name="mode" defaultValue={rule?.mode ?? "sequential"}><option value="sequential">After lower levels</option><option value="parallel">At the same time</option></NativeSelect></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={rule?.is_active ?? true} className="size-4 accent-brand-600" />Active</label>
          {state && !state.ok && <FormMessage state={state} />}
          <div className="flex justify-end"><SubmitButton pendingLabel="Saving…">Save rule</SubmitButton></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteApprovalRule({ id }: { id: string }) {
  return <ConfirmAction action={deleteApprovalRule} fields={{ id }} label="Delete" variant="ghost" confirmLabel="Delete" title="Delete this rule?" description="Approvals already requested are not affected." />;
}

export type PricingRule = {
  id: string; name: string; scope: string; category_id: string | null; product_id: string | null; customer_id: string | null; min_quantity: string | null;
  discount_type: string; discount_value: string; priority: number; stackable: boolean; starts_at: string | null; ends_at: string | null; is_active: boolean;
};
type Opt = { id: string; label: string };

export function PricingRuleDialog({ rule, categories, products, customers }: { rule?: PricingRule; categories: Opt[]; products: Opt[]; customers: Opt[] }) {
  const { open, setOpen, state, formAction, formActionOnReset } = useDialogForm(savePricingRule);
  const [scope, setScope] = useState(rule?.scope ?? "all");
  const e = (n: string) => fieldError(state, n);
  const k = rule?.id ?? "new";
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{rule ? <Button size="sm" variant="ghost"><Pencil className="size-4" /> Edit</Button> : <Button><Plus className="size-4" /> New rule</Button>}</DialogTrigger>
      <DialogContent title={rule ? "Edit pricing rule" : "New pricing rule"} description="Discounts applied automatically when quotations are priced.">
        <form action={formAction} onReset={formActionOnReset} className="grid gap-4">
          {rule && <input type="hidden" name="id" value={rule.id} />}
          <Field label="Name" htmlFor={`pn-${k}`} error={e("name")}><Input id={`pn-${k}`} name="name" defaultValue={rule?.name ?? ""} placeholder="e.g. 5% off for 10 or more" required /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Applies to" htmlFor={`ps-${k}`}>
              <NativeSelect id={`ps-${k}`} name="scope" value={scope} onChange={(ev) => setScope(ev.target.value)}>
                <option value="all">All products</option><option value="category">A category</option><option value="product">A product</option><option value="customer">A customer</option>
              </NativeSelect>
            </Field>
            {scope === "category" && <Field label="Category" htmlFor={`pc-${k}`} error={e("categoryId")}><NativeSelect id={`pc-${k}`} name="categoryId" defaultValue={rule?.category_id ?? ""}><option value="">Choose…</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</NativeSelect></Field>}
            {scope === "product" && <Field label="Product" htmlFor={`pp-${k}`} error={e("productId")}><NativeSelect id={`pp-${k}`} name="productId" defaultValue={rule?.product_id ?? ""}><option value="">Choose…</option>{products.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</NativeSelect></Field>}
            {scope === "customer" && <Field label="Customer" htmlFor={`pcu-${k}`} error={e("customerId")}><NativeSelect id={`pcu-${k}`} name="customerId" defaultValue={rule?.customer_id ?? ""}><option value="">Choose…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</NativeSelect></Field>}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Minimum quantity" htmlFor={`pq-${k}`} optional error={e("minQuantity")}><Input id={`pq-${k}`} name="minQuantity" defaultValue={rule?.min_quantity ? String(Number(rule.min_quantity)) : ""} inputMode="decimal" /></Field>
            <Field label="Discount" htmlFor={`pv-${k}`} error={e("discountValue")}><Input id={`pv-${k}`} name="discountValue" defaultValue={rule ? String(Number(rule.discount_value)) : "5"} inputMode="decimal" required /></Field>
            <Field label="Type" htmlFor={`pt-${k}`}><NativeSelect id={`pt-${k}`} name="discountType" defaultValue={rule?.discount_type ?? "percent"}><option value="percent">% off</option><option value="fixed">₹ off per unit</option></NativeSelect></Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Starts" htmlFor={`pst-${k}`} optional><Input id={`pst-${k}`} name="startsAt" type="date" defaultValue={day(rule?.starts_at ?? null)} /></Field>
            <Field label="Ends" htmlFor={`pe-${k}`} optional error={e("endsAt")}><Input id={`pe-${k}`} name="endsAt" type="date" defaultValue={day(rule?.ends_at ?? null)} /></Field>
            <Field label="Priority" htmlFor={`ppr-${k}`} hint="Lower wins a tie"><Input id={`ppr-${k}`} name="priority" type="number" min={0} max={10000} defaultValue={rule?.priority ?? 100} /></Field>
          </div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="stackable" defaultChecked={rule?.stackable ?? false} className="mt-0.5 size-4 accent-brand-600" /><span>Can combine with other rules<span className="block text-xs text-ink-subtle">Otherwise only the best non-combining rule applies.</span></span></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={rule?.is_active ?? true} className="size-4 accent-brand-600" />Active</label>
          {state && !state.ok && <FormMessage state={state} />}
          <div className="flex justify-end"><SubmitButton pendingLabel="Saving…">Save rule</SubmitButton></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeletePricingRule({ id }: { id: string }) {
  return <ConfirmAction action={deletePricingRule} fields={{ id }} label="Delete" variant="ghost" confirmLabel="Delete" title="Delete this rule?" description="Saved quotations keep their prices." />;
}
