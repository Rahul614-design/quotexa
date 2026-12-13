"use client";

import Link from "next/link";

import { Copy, Download, Pencil } from "lucide-react";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { FormMessage, SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { changeQuotationStatus, deleteDraftQuotation, duplicateQuotation } from "@/server/actions/quotations";
import { RemindOnWhatsApp, RevokeLinks, SendQuotation, SubmitForApproval } from "./share-panel";

export function QuotationActions({ id, status, canEdit, canCreate, approvalPending, hasRules, hasEmail, emailReady, hasLink, hasPhone = false, whatsappReady = false }: {
  id: string; status: string; canEdit: boolean; canCreate: boolean; approvalPending: boolean; hasRules: boolean; hasEmail: boolean; emailReady: boolean; hasLink: boolean; hasPhone?: boolean; whatsappReady?: boolean;
}) {
  const [dupState, dup, , dupOnReset] = useFormAction(duplicateQuotation, null);
  const editable = ["draft", "pending_approval", "approved", "sent", "viewed"].includes(status);
  const open = ["sent", "viewed", "approved"].includes(status);
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-2">
        <Button asChild variant="secondary" size="sm"><a href={`/quotations/${id}/pdf`} target="_blank" rel="noopener"><Download className="size-4" /> PDF</a></Button>
        {canEdit && editable && <Button asChild variant="secondary" size="sm"><Link href={`/quotations/${id}/edit`}><Pencil className="size-4" /> Edit</Link></Button>}
        {canCreate && (
          <form action={dup} onReset={dupOnReset}>
            <input type="hidden" name="id" value={id} />
            <SubmitButton size="sm" variant="secondary" pendingLabel="Copying…"><Copy className="size-4" /> Duplicate</SubmitButton>
          </form>
        )}
        {canEdit && status === "draft" && hasRules && !approvalPending && <SubmitForApproval id={id} />}
        {/* One element in one place: when sending turns a draft into "sent", the
            dialog must stay mounted so it can show the new customer link. */}
        {canEdit && (((status === "draft" || status === "approved") && !approvalPending) || status === "sent" || status === "viewed") && (
          <SendQuotation id={id} label={status === "sent" || status === "viewed" ? "Send again" : "Send"} hasEmail={hasEmail} emailReady={emailReady} hasPhone={hasPhone} whatsappReady={whatsappReady} />
        )}
        {canEdit && whatsappReady && hasPhone && (status === "sent" || status === "viewed") && <RemindOnWhatsApp id={id} />}
        {canEdit && hasLink && <RevokeLinks id={id} />}
        {canEdit && open && (
          <>
            <ConfirmAction action={changeQuotationStatus} fields={{ id, to: "accepted" }} label="Customer accepted" confirmVariant="primary" confirmLabel="Mark accepted"
              title="Mark as accepted?" description="Record that the customer accepted this quotation (for example by phone or in person)." />
            <ConfirmAction action={changeQuotationStatus} fields={{ id, to: "rejected" }} label="Customer rejected" confirmLabel="Mark rejected" title="Mark as rejected?">
              <Textarea name="reason" placeholder="Reason (optional), e.g. price too high" rows={3} maxLength={1000} aria-label="Rejection reason" />
            </ConfirmAction>
          </>
        )}
        {canEdit && editable && status !== "draft" && (
          <ConfirmAction action={changeQuotationStatus} fields={{ id, to: "cancelled" }} label="Cancel" variant="ghost" confirmLabel="Cancel quotation" title="Cancel this quotation?" description="It stays in your records but can no longer be edited or accepted." />
        )}
        {canEdit && status === "draft" && (
          <ConfirmAction action={deleteDraftQuotation} fields={{ id }} label="Delete draft" variant="ghost" confirmLabel="Delete" title="Delete this draft?" description="The draft is removed from your list. Its number is not reused." />
        )}
      </div>
      {dupState && !dupState.ok && <FormMessage state={dupState} />}
    </div>
  );
}
