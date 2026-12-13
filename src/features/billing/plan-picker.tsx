"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { ConfirmAction } from "@/components/forms/confirm-action";
import { FormMessage, SubmitButton, useFormAction } from "@/components/forms/form-parts";
import { Badge } from "@/components/ui/badge";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import { cancelPlan, choosePlan } from "@/server/actions/billing";

export type PlanCard = { id: string; name: string; description: string | null; priceMonthly: string; priceYearly: string; limits: string[]; features: string[]; current: boolean; pending: boolean; trial?: boolean };

function Choose({ plan, cycle, canChange }: { plan: PlanCard; cycle: "monthly" | "yearly"; canChange: boolean }) {
  const [state, action, , actionOnReset] = useFormAction(choosePlan, null);
  useEffect(() => {
    if (state?.ok && state.data.checkoutUrl) window.location.assign(state.data.checkoutUrl);
  }, [state]);
  const price = Number(cycle === "yearly" ? plan.priceYearly : plan.priceMonthly);
  if (!canChange) return null;
  return (
    <form action={action} onReset={actionOnReset} className="grid gap-2">
      <input type="hidden" name="planId" value={plan.id} />
      <input type="hidden" name="cycle" value={cycle} />
      <SubmitButton variant={plan.current ? "secondary" : "primary"} disabled={plan.current && price === 0} pendingLabel="Please wait…">
        {plan.current && plan.trial && price > 0 ? `Subscribe to ${plan.name}` : plan.current ? (price === 0 ? "Current plan" : "Renew or change cycle") : price === 0 ? `Switch to ${plan.name}` : `Choose ${plan.name}`}
      </SubmitButton>
      {state && <FormMessage state={state} />}
    </form>
  );
}

export function PlanPicker({ plans, canChange, initialCycle }: { plans: PlanCard[]; canChange: boolean; initialCycle: "monthly" | "yearly" }) {
  const [cycle, setCycle] = useState(initialCycle);
  return (
    <div className="grid gap-4">
      <div className="inline-flex w-fit rounded-lg border border-line bg-white p-1 text-sm" role="radiogroup" aria-label="Billing cycle">
        {(["monthly", "yearly"] as const).map((c) => (
          <button key={c} type="button" role="radio" aria-checked={cycle === c} onClick={() => setCycle(c)} className={cn("rounded-md px-3 py-1.5", cycle === c ? "bg-navy-900 text-white" : "text-ink-muted hover:text-ink")}>
            {c === "monthly" ? "Monthly" : "Yearly (2 months free)"}
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {plans.map((p) => {
          const price = Number(cycle === "yearly" ? p.priceYearly : p.priceMonthly);
          return (
            <div key={p.id} className={cn("flex flex-col gap-4 rounded-card border bg-white p-5", p.current ? "border-brand-600 ring-1 ring-brand-600" : "border-line")}>
              <div>
                <div className="flex items-center gap-2"><h3 className="text-lg font-semibold text-navy-900">{p.name}</h3>{p.current && <Badge tone="info">{p.trial ? "Your trial" : "Current"}</Badge>}{p.pending && <Badge tone="warning">Awaiting payment</Badge>}</div>
                {p.description && <p className="mt-1 text-sm text-ink-muted">{p.description}</p>}
              </div>
              <p className="tabular text-2xl font-semibold text-navy-900">{price === 0 ? "Free" : formatINR(price)}<span className="text-sm font-normal text-ink-muted">{price === 0 ? "" : cycle === "yearly" ? " / year" : " / month"}</span></p>
              <ul className="grid gap-1.5 text-sm">
                {[...p.limits, ...p.features].map((f) => <li key={f} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />{f}</li>)}
              </ul>
              <div className="mt-auto"><Choose plan={p} cycle={cycle} canChange={canChange} /></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CancelPlan() {
  return <ConfirmAction action={cancelPlan} fields={{}} label="Cancel subscription" variant="ghost" confirmLabel="Cancel at period end" title="Cancel your subscription?" description="You keep your plan until the end of the period you have paid for. After that, paid features turn off. Your data stays." />;
}
