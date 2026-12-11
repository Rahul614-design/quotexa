"use client";

import { useFormAction } from "@/components/forms/form-parts";
import { useEffect, useState } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import type { FormState } from "@/lib/action-result";
import { FormMessage, SubmitButton } from "./form-parts";

/**
 * A button that asks for confirmation, then submits a server action with the
 * given hidden fields. Used for archive, delete, cancel and similar actions.
 */
export function ConfirmAction({
  action, fields, label, title, description, confirmLabel = "Confirm", variant = "secondary", confirmVariant = "danger", size = "sm", children,
}: {
  action: (prev: FormState<unknown>, fd: FormData) => Promise<FormState<unknown>>;
  fields: Record<string, string>;
  label: React.ReactNode;
  title: string;
  description?: string;
  confirmLabel?: string;
  variant?: ButtonProps["variant"];
  confirmVariant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, , formActionOnReset] = useFormAction(action, null);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- close after a successful submit
  useEffect(() => { if (state?.ok) setOpen(false); }, [state]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button type="button" variant={variant} size={size}>{label}</Button></DialogTrigger>
      <DialogContent title={title} description={description}>
        <form action={formAction} onReset={formActionOnReset} className="flex flex-col gap-4">
          {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          {children}
          {state && !state.ok && <FormMessage state={state} />}
          <div className="flex justify-end gap-2">
            <DialogClose asChild><Button type="button" variant="ghost">Cancel</Button></DialogClose>
            <SubmitButton variant={confirmVariant}>{confirmLabel}</SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
