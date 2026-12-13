"use client";

import { useState } from "react";
import { Check, Copy, Send, ShieldCheck } from "lucide-react";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { FormMessage, SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { submitForApproval } from "@/server/actions/approvals";
import { remindOnWhatsApp, revokeQuotationLinks, shareQuotation } from "@/server/actions/sharing";

export function SubmitForApproval({ id }: { id: string }) {
  const [state, action, , actionOnReset] = useFormAction(submitForApproval, null);
  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col items-end gap-2">
      <input type="hidden" name="id" value={id} />
      <SubmitButton size="sm" variant="secondary" pendingLabel="Submitting…"><ShieldCheck className="size-4" /> Submit for approval</SubmitButton>
      {state && <FormMessage state={state} />}
    </form>
  );
}

export function SendQuotation({ id, label, hasEmail, emailReady, hasPhone = false, whatsappReady = false }: { id: string; label: string; hasEmail: boolean; emailReady: boolean; hasPhone?: boolean; whatsappReady?: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, , actionOnReset] = useFormAction(shareQuotation, null);
  const [copied, setCopied] = useState(false);
  const data = state?.ok ? state.data : null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm"><Send className="size-4" /> {label}</Button></DialogTrigger>
      <DialogContent title={data ? "Quotation sent" : "Send to customer"} description={data ? "Share this link with your customer. Only the newest link works." : "The customer gets a private link to view, download, accept or ask for changes. No login needed."}>
        {!data ? (
          <form action={action} onReset={actionOnReset} className="grid gap-4">
            <input type="hidden" name="id" value={id} />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="email" defaultChecked={hasEmail && emailReady} disabled={!hasEmail || !emailReady} className="mt-0.5 size-4 accent-brand-600" />
              <span>Email the link to the customer{!hasEmail ? " (no email address on file)" : !emailReady ? " (email is not set up yet)" : ""}</span>
            </label>
            {whatsappReady && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="whatsapp" defaultChecked={hasPhone} disabled={!hasPhone} className="mt-0.5 size-4 accent-brand-600" />
                <span>Send it on WhatsApp{!hasPhone ? " (no phone number on file)" : ""}</span>
              </label>
            )}
            {state && !state.ok && <FormMessage state={state} />}
            <div className="flex justify-end"><SubmitButton pendingLabel="Sending…">Create link and send</SubmitButton></div>
          </form>
        ) : (
          <div className="grid gap-3">
            {data.emailed && <p className="text-sm text-emerald-700">Emailed to the customer.</p>}
            {data.emailNote && <p className="text-sm text-amber-700">{data.emailNote}</p>}
            {data.whatsappSent && <p className="text-sm text-emerald-700">Sent to the customer on WhatsApp.</p>}
            {data.whatsappNote && <p className="text-sm text-amber-700">{data.whatsappNote}</p>}
            <div className="flex gap-2">
              <input readOnly value={data.url} className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 font-mono text-xs" aria-label="Customer link" onFocus={(e) => e.target.select()} />
              <Button type="button" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(data.url); setCopied(true); }}>{copied ? <Check className="size-4" /> : <Copy className="size-4" />}{copied ? "Copied" : "Copy"}</Button>
            </div>
            {!data.whatsappSent && (
              <Button asChild variant="secondary">
                <a href={`https://wa.me/${data.phone ?? ""}?text=${encodeURIComponent(data.whatsappText)}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function RevokeLinks({ id }: { id: string }) {
  return (
    <ConfirmAction action={revokeQuotationLinks} fields={{ id }} label="Turn off link" variant="ghost" confirmLabel="Turn off" title="Turn off the customer link?" description="The customer will no longer be able to open this quotation. Sending again creates a new link." />
  );
}

export function RemindOnWhatsApp({ id }: { id: string }) {
  return (
    <ConfirmAction action={remindOnWhatsApp} fields={{ id }} label="WhatsApp reminder" variant="ghost" confirmLabel="Send reminder" title="Send a reminder on WhatsApp?" description="The customer gets a short reminder with a fresh link to the quotation. Older links stop working." />
  );
}
