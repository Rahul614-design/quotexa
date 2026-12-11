"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { FormMessage, SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Label, Textarea } from "@/components/ui/input";
import { decideApproval } from "@/server/actions/approvals";

function DecisionDialog({ requestId, decision, title }: { requestId: string; decision: "approve" | "reject"; title: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, , actionOnReset] = useFormAction(decideApproval, null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close after a successful submit
  useEffect(() => { if (state?.ok) setOpen(false); }, [state]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={decision === "approve" ? "primary" : "secondary"}>{decision === "approve" ? <><Check className="size-4" /> Approve</> : <><X className="size-4" /> Reject</>}</Button>
      </DialogTrigger>
      <DialogContent title={title}>
        <form action={action} onReset={actionOnReset} className="grid gap-4">
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="decision" value={decision} />
          <div className="grid gap-1.5">
            <Label htmlFor={`c-${requestId}-${decision}`}>{decision === "approve" ? "Comment (optional)" : "What needs to change?"}</Label>
            <Textarea id={`c-${requestId}-${decision}`} name="comment" rows={3} maxLength={2000} required={decision === "reject"} />
          </div>
          {state && !state.ok && <FormMessage state={state} />}
          <div className="flex justify-end"><SubmitButton variant={decision === "approve" ? "primary" : "danger"}>{decision === "approve" ? "Approve" : "Reject"}</SubmitButton></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ApprovalButtons({ requestId, number }: { requestId: string; number: string }) {
  return (
    <div className="flex justify-end gap-2">
      <DecisionDialog requestId={requestId} decision="reject" title={`Reject ${number}?`} />
      <DecisionDialog requestId={requestId} decision="approve" title={`Approve ${number}?`} />
    </div>
  );
}
