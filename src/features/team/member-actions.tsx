"use client";


import { NativeSelect } from "@/components/ui/input";
import { SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { ROLE_LABELS, type OrgRole } from "@/lib/permissions";
import { changeMemberRole, resendInvitation, revokeInvitation, setMemberStatus } from "@/server/actions/team";
import type { FormState } from "@/lib/action-result";
import { ShareLink } from "./share-link";

function InlineResult({ state }: { state: FormState<unknown> }) {
  if (!state) return null;
  return <span role="status" className={state.ok ? "text-xs text-emerald-700" : "text-xs text-red-600"}>{state.ok ? state.message : state.error}</span>;
}

export function RoleSelect({ memberId, role, assignable }: { memberId: string; role: OrgRole; assignable: OrgRole[] }) {
  const [state, action, , actionOnReset] = useFormAction(changeMemberRole, null);
  const options = Array.from(new Set([role, ...assignable]));
  return (
    <form action={action} onReset={actionOnReset} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="memberId" value={memberId} />
      <NativeSelect name="role" defaultValue={role} aria-label="Role" className="h-8 w-44 text-xs">
        {options.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
      </NativeSelect>
      <SubmitButton size="sm" variant="secondary">Save</SubmitButton>
      <InlineResult state={state} />
    </form>
  );
}

export function StatusToggle({ memberId, status }: { memberId: string; status: "active" | "disabled" }) {
  const [state, action, , actionOnReset] = useFormAction(setMemberStatus, null);
  const next = status === "active" ? "disabled" : "active";
  return (
    <form action={action} onReset={actionOnReset} className="flex items-center gap-2">
      <input type="hidden" name="memberId" value={memberId} />
      <input type="hidden" name="status" value={next} />
      <SubmitButton size="sm" variant={next === "disabled" ? "ghost" : "secondary"} className={next === "disabled" ? "text-red-600 hover:text-red-700" : undefined}>
        {next === "disabled" ? "Remove access" : "Restore access"}
      </SubmitButton>
      <InlineResult state={state} />
    </form>
  );
}

export function InvitationActions({ id }: { id: string }) {
  const [resendState, resend, , resendOnReset] = useFormAction(resendInvitation, null);
  const [revokeState, revoke, , revokeOnReset] = useFormAction(revokeInvitation, null);
  const shareUrl = resendState?.ok ? resendState.data.shareUrl : null;
  return (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <div className="flex flex-wrap items-center justify-end gap-1">
        <form action={resend} onReset={resendOnReset}><input type="hidden" name="id" value={id} /><SubmitButton size="sm" variant="ghost">Resend</SubmitButton></form>
        <form action={revoke} onReset={revokeOnReset}><input type="hidden" name="id" value={id} /><SubmitButton size="sm" variant="ghost" className="text-red-600 hover:text-red-700">Revoke</SubmitButton></form>
        {!shareUrl && <InlineResult state={resendState ?? revokeState} />}
      </div>
      {shareUrl && (
        <div className="flex w-full flex-col gap-1 sm:w-96">
          <p className="text-xs text-ink-muted">{resendState?.ok && resendState.message}</p>
          <ShareLink url={shareUrl} />
        </div>
      )}
    </div>
  );
}
