"use client";

import { useEffect, useState } from "react";
import { Check, Copy, IndianRupee, Link2 } from "lucide-react";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { formatINR } from "@/lib/money";
import { PAYMENT_MODES } from "@/lib/validation/payment";
import { createQuotationPaymentLink, recordPayment, voidPayment } from "@/server/actions/payments";

export function RecordPayment({ quotationId, balance, today }: { quotationId: string; balance: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, , actionOnReset] = useFormAction(recordPayment, null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close after a successful submit
  useEffect(() => { if (state?.ok) setOpen(false); }, [state]);
  const e = (n: string) => fieldError(state, n);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm"><IndianRupee className="size-4" /> Record payment</Button></DialogTrigger>
      <DialogContent title="Record a payment" description={`Balance due: ${formatINR(balance)}. A receipt number is given automatically.`}>
        <form action={action} onReset={actionOnReset} className="grid gap-4">
          <input type="hidden" name="quotationId" value={quotationId} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Amount (₹)" htmlFor="amount" error={e("amount")}>
              <Input {...a11y("amount", e("amount"))} inputMode="decimal" defaultValue={balance} required />
            </Field>
            <Field label="Date received" htmlFor="paidAt" error={e("paidAt")}>
              <Input {...a11y("paidAt", e("paidAt"))} type="date" max={today} defaultValue={today} required />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Mode" htmlFor="mode">
              <NativeSelect {...a11y("mode")} defaultValue="upi">{PAYMENT_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</NativeSelect>
            </Field>
            <Field label="Reference" htmlFor="reference" optional hint="UTR, cheque number…" error={e("reference")}>
              <Input {...a11y("reference", e("reference"))} maxLength={120} />
            </Field>
          </div>
          <Field label="Notes" htmlFor="notes" optional><Textarea {...a11y("notes")} rows={2} maxLength={2000} /></Field>
          {state && !state.ok && <FormMessage state={state} />}
          <div className="flex justify-end"><SubmitButton pendingLabel="Saving…">Save payment</SubmitButton></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PaymentLinkButton({ quotationId, balance, whatsappReady = false, hasPhone = false }: { quotationId: string; balance: string; whatsappReady?: boolean; hasPhone?: boolean }) {
  const [state, action, , actionOnReset] = useFormAction(createQuotationPaymentLink, null);
  const [copied, setCopied] = useState(false);
  const data = state?.ok ? state.data : null;
  const e = (n: string) => fieldError(state, n);
  return (
    <Dialog>
      <DialogTrigger asChild><Button size="sm" variant="secondary"><Link2 className="size-4" /> Payment link</Button></DialogTrigger>
      <DialogContent title={data ? "Payment link ready" : "Collect online with Razorpay"} description={data ? "Send it to the customer. The payment is recorded automatically when they pay." : "The customer pays by UPI, card or net banking on Razorpay's secure page."}>
        {!data ? (
          <form action={action} onReset={actionOnReset} className="grid gap-4">
            <input type="hidden" name="quotationId" value={quotationId} />
            <Field label="Amount (₹)" htmlFor="link-amount" error={e("amount")} hint="Ask for an advance or the full balance.">
              <Input id="link-amount" name="amount" inputMode="decimal" defaultValue={balance} required aria-invalid={e("amount") ? true : undefined} />
            </Field>
            {whatsappReady && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="whatsapp" defaultChecked={hasPhone} disabled={!hasPhone} className="mt-0.5 size-4 accent-brand-600" />
                <span>Send the link to the customer on WhatsApp{!hasPhone ? " (no phone number on file)" : ""}</span>
              </label>
            )}
            {state && !state.ok && <FormMessage state={state} />}
            <div className="flex justify-end"><SubmitButton pendingLabel="Creating…">Create link</SubmitButton></div>
          </form>
        ) : (
          <div className="grid gap-3">
            {data.whatsappSent && <p className="text-sm text-emerald-700">Sent to the customer on WhatsApp.</p>}
            {data.whatsappNote && <p className="text-sm text-amber-700">{data.whatsappNote}</p>}
            <div className="flex gap-2">
              <input readOnly value={data.url} className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 font-mono text-xs" aria-label="Payment link" onFocus={(ev) => ev.target.select()} />
              <Button type="button" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(data.url); setCopied(true); }}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />}{copied ? "Copied" : "Copy"}</Button>
            </div>
            <Button asChild variant="secondary">
              <a href={`https://wa.me/${data.phone ?? ""}?text=${encodeURIComponent(data.whatsappText)}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function VoidPayment({ id, pending }: { id: string; pending?: boolean }) {
  return (
    <ConfirmAction action={voidPayment} fields={{ id }} label={pending ? "Cancel link" : "Void"} variant="ghost" confirmLabel={pending ? "Cancel link" : "Void payment"}
      title={pending ? "Cancel this payment link?" : "Void this payment?"}
      description={pending ? "The customer will no longer be able to pay through it." : "The receipt stays on record marked VOID and the amount is added back to the balance."}>
      <Field label="Reason" htmlFor={`reason-${id}`}><Input id={`reason-${id}`} name="reason" required minLength={3} maxLength={500} placeholder={pending ? "e.g. Amount changed" : "e.g. Cheque bounced"} /></Field>
    </ConfirmAction>
  );
}
