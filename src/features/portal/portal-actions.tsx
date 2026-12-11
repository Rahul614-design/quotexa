"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, MessageSquare, PencilLine, XCircle } from "lucide-react";
import { FormMessage, SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { portalAction, portalRecordView } from "@/server/actions/portal";

export function RecordView({ token }: { token: string }) {
  useEffect(() => {
    void portalRecordView(token);
  }, [token]);
  return null;
}

type Mode = "accept" | "reject" | "comment" | "change" | null;

export function PortalActions({ token, canDecide }: { token: string; canDecide: boolean }) {
  const [mode, setMode] = useState<Mode>(null);
  const [state, action, , actionOnReset] = useFormAction(portalAction, null);
  const done = state?.ok;
  if (done) return <FormMessage state={state} />;
  const form = (act: string, body: React.ReactNode, submit: string, variant: "primary" | "danger" | "secondary" = "primary") => (
    <form action={action} onReset={actionOnReset} className="grid gap-3 rounded-lg border border-line bg-canvas/60 p-4">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="action" value={act} />
      {body}
      {state && !state.ok && <FormMessage state={state} />}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => setMode(null)}>Back</Button>
        <SubmitButton variant={variant} pendingLabel="Sending…">{submit}</SubmitButton>
      </div>
    </form>
  );
  return (
    <div className="grid gap-3">
      {mode === null && (
        <div className="flex flex-wrap gap-2">
          {canDecide && <Button onClick={() => setMode("accept")}><CheckCircle2 className="size-4" /> Accept quotation</Button>}
          {canDecide && <Button variant="secondary" onClick={() => setMode("reject")}><XCircle className="size-4" /> Decline</Button>}
          <Button variant="secondary" onClick={() => setMode("change")}><PencilLine className="size-4" /> Request changes</Button>
          <Button variant="ghost" onClick={() => setMode("comment")}><MessageSquare className="size-4" /> Ask a question</Button>
        </div>
      )}
      {mode === "accept" && form("accepted", (
        <>
          <p className="text-sm">By accepting, you confirm the items, prices and terms in this quotation.</p>
          <div className="grid gap-1.5"><Label htmlFor="signer">Your full name</Label><Input id="signer" name="signer" required maxLength={120} autoComplete="name" /></div>
          <div className="grid gap-1.5"><Label htmlFor="acc-msg">Message (optional)</Label><Textarea id="acc-msg" name="message" rows={2} maxLength={4000} /></div>
        </>
      ), "Accept quotation")}
      {mode === "reject" && form("rejected", (
        <div className="grid gap-1.5"><Label htmlFor="rej-msg">Why are you declining?</Label><Textarea id="rej-msg" name="message" rows={3} required maxLength={4000} placeholder="e.g. Price is above our budget" /></div>
      ), "Decline quotation", "danger")}
      {mode === "change" && form("change_request", (
        <div className="grid gap-1.5"><Label htmlFor="chg-msg">What would you like changed?</Label><Textarea id="chg-msg" name="message" rows={4} required maxLength={4000} /></div>
      ), "Send request")}
      {mode === "comment" && form("comment", (
        <div className="grid gap-1.5"><Label htmlFor="cmt-msg">Your question</Label><Textarea id="cmt-msg" name="message" rows={3} required maxLength={4000} /></div>
      ), "Send")}
    </div>
  );
}
