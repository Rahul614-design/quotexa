"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { FormMessage, SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type OrgRole } from "@/lib/permissions";
import { sendOnboardingInvites } from "@/server/actions/organization";

type Row = { key: number; email: string; role: OrgRole };

export function TeamStep({ assignable, maxUsers }: { assignable: OrgRole[]; maxUsers: number | null }) {
  const [state, action, , actionOnReset] = useFormAction(sendOnboardingInvites, null);
  const defaultRole = assignable.includes("sales_executive") ? "sales_executive" : assignable[0];
  const [rows, setRows] = useState<Row[]>([{ key: 1, email: "", role: defaultRole }]);
  const filled = rows.filter((r) => r.email.trim() !== "");
  const payload = JSON.stringify({ invites: filled.map(({ email, role }) => ({ email, role })) });
  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <form action={action} onReset={actionOnReset} className="flex flex-col gap-4">
      <FormMessage state={state} />
      <input type="hidden" name="payload" value={payload} />
      <div className="flex flex-col gap-3">
        {rows.map((r) => (
          <div key={r.key} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_190px_36px]">
            <Input type="email" aria-label="Email address" placeholder="colleague@company.com" value={r.email} onChange={(e) => update(r.key, { email: e.target.value })} className="col-span-2 sm:col-span-1" />
            <NativeSelect aria-label="Role" value={r.role} onChange={(e) => update(r.key, { role: e.target.value as OrgRole })}>
              {assignable.map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
            </NativeSelect>
            <Button type="button" variant="ghost" size="icon" aria-label="Remove" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} disabled={rows.length === 1}>
              <Trash2 />
            </Button>
          </div>
        ))}
      </div>
      {rows.length < 10 && (
        <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => setRows((rs) => [...rs, { key: Math.max(...rs.map((x) => x.key)) + 1, email: "", role: defaultRole }])}>
          <Plus /> Add another
        </Button>
      )}
      <dl className="grid gap-2 rounded-lg bg-canvas p-3 text-xs text-ink-muted">
        {assignable.map((role) => (
          <div key={role}><dt className="inline font-medium text-ink">{ROLE_LABELS[role]}: </dt><dd className="inline">{ROLE_DESCRIPTIONS[role]}</dd></div>
        ))}
      </dl>
      {maxUsers !== null && <p className="text-xs text-ink-subtle">Your plan includes up to {maxUsers} users, including you.</p>}
      <div className="flex flex-wrap justify-end gap-2 pt-2">
        <SubmitButton name="intent" value="skip" variant="ghost">Skip for now</SubmitButton>
        <SubmitButton name="intent" value="send" disabled={filled.length === 0} pendingLabel="Sending…">
          Send {filled.length > 1 ? `${filled.length} invitations` : "invitation"}
        </SubmitButton>
      </div>
    </form>
  );
}
