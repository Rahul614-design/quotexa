"use client";

import { useEffect, useState } from "react";
import { CalendarPlus, Check } from "lucide-react";
import { Field, FormMessage, SubmitButton, a11y, fieldError, useFormAction } from "@/components/forms/form-parts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input, NativeSelect, Textarea } from "@/components/ui/input";
import { FOLLOW_UP_TYPES } from "@/lib/validation/follow-up";
import { closeFollowUp, createFollowUp } from "@/server/actions/follow-ups";

type Opt = { id: string; label: string };

export function NewFollowUp({ quotationId, customerId, customers, members, defaultDue, label = "Add follow-up" }: {
  quotationId?: string; customerId?: string; customers?: Opt[]; members?: Opt[]; defaultDue: string; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, , actionOnReset] = useFormAction(createFollowUp, null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close after a successful submit
  useEffect(() => { if (state?.ok) setOpen(false); }, [state]);
  const e = (n: string) => fieldError(state, n);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="secondary"><CalendarPlus className="size-4" /> {label}</Button></DialogTrigger>
      <DialogContent title="Schedule a follow-up" description="It shows on the dashboard and in Follow-ups until it's done.">
        <form action={action} onReset={actionOnReset} className="grid gap-4">
          {quotationId && <input type="hidden" name="quotationId" value={quotationId} />}
          {customerId && <input type="hidden" name="customerId" value={customerId} />}
          {!quotationId && !customerId && customers && (
            <Field label="Customer" htmlFor="customerId" error={e("customerId")}>
              <NativeSelect {...a11y("customerId", e("customerId"))} required defaultValue="">
                <option value="">Choose…</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </NativeSelect>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Type" htmlFor="type">
              <NativeSelect {...a11y("type")} defaultValue="call">{FOLLOW_UP_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</NativeSelect>
            </Field>
            <Field label="When" htmlFor="dueAt" error={e("dueAt")}>
              <Input {...a11y("dueAt", e("dueAt"))} type="datetime-local" defaultValue={defaultDue} required />
            </Field>
          </div>
          {members && members.length > 0 && (
            <Field label="Assign to" htmlFor="assignedTo">
              <NativeSelect {...a11y("assignedTo")} defaultValue=""><option value="">Me</option>{members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</NativeSelect>
            </Field>
          )}
          <Field label="Notes" htmlFor="notes" optional><Textarea {...a11y("notes")} rows={3} maxLength={4000} placeholder="What to discuss" /></Field>
          {state && !state.ok && <FormMessage state={state} />}
          <div className="flex justify-end"><SubmitButton pendingLabel="Saving…">Schedule</SubmitButton></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CompleteFollowUp({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, , actionOnReset] = useFormAction(closeFollowUp, null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close after a successful submit
  useEffect(() => { if (state?.ok) setOpen(false); }, [state]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="ghost"><Check className="size-4" /> Done</Button></DialogTrigger>
      <DialogContent title="Close follow-up">
        <form action={action} onReset={actionOnReset} className="grid gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Outcome" htmlFor={`outcome-${id}`} optional><Textarea id={`outcome-${id}`} name="outcome" rows={3} maxLength={2000} placeholder="e.g. Customer will confirm by Friday" /></Field>
          {state && !state.ok && <FormMessage state={state} />}
          <div className="flex justify-end gap-2">
            <SubmitButton variant="ghost" name="status" value="cancelled">Cancel follow-up</SubmitButton>
            <SubmitButton name="status" value="done">Mark done</SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
