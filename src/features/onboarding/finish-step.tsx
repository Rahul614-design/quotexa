import { CheckCircle2 } from "lucide-react";
import { SubmitButton } from "@/components/forms/form-parts";
import { completeOnboarding } from "@/server/actions/organization";

export function FinishStep({ summary }: { summary: { label: string; done: boolean }[] }) {
  return (
    <form action={completeOnboarding} className="flex flex-col gap-5">
      <ul className="flex flex-col gap-2">
        {summary.map((s) => (
          <li key={s.label} className="flex items-center gap-2 text-sm">
            <CheckCircle2 className={s.done ? "size-4 text-emerald-600" : "size-4 text-slate-300"} aria-hidden />
            <span className={s.done ? "text-ink" : "text-ink-muted"}>{s.label}{!s.done && " (you can do this later)"}</span>
          </li>
        ))}
      </ul>
      <div className="flex justify-end">
        <SubmitButton size="lg" pendingLabel="Opening your dashboard…">Go to dashboard</SubmitButton>
      </div>
    </form>
  );
}
