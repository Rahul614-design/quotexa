"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatINR, formatINRCompact } from "@/lib/money";

type Month = { key: string; label: string; revenue: string; accepted: string };

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-md">
      <p className="text-ink-muted">{label}</p>
      <p className="tabular font-semibold text-ink">{formatINR(payload[0].value)}</p>
    </div>
  );
}

/** Payments received per month: one series, so no legend; values on hover. */
export function MonthlyRevenueChart({ months }: { months: Month[] }) {
  const data = months.map((m) => ({ label: m.label, value: Number(m.revenue) }));
  const empty = data.every((d) => d.value === 0);
  return (
    <div className="relative h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="#E4E8F0" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#51607A" }} />
          <YAxis hide={empty} tickLine={false} axisLine={false} width={56} tick={{ fontSize: 11, fill: "#51607A" }} tickFormatter={(v: number) => formatINRCompact(v)} />
          <Tooltip cursor={{ fill: "#EFF5FF" }} content={<ChartTooltip />} />
          <Bar dataKey="value" name="Payments received" fill="#2563EB" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
      {empty && <p className="absolute inset-0 flex items-center justify-center px-6 text-center"><span className="rounded-md bg-white px-3 py-1 text-sm text-ink-muted">No payments received in the last 12 months yet.</span></p>}
    </div>
  );
}
