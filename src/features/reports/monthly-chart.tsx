"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatINR, formatINRCompact } from "@/lib/money";

type Row = { label: string; accepted: number; collected: number };

function Tip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-md">
      <p className="mb-1 text-ink-muted">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2"><span className="inline-block size-2 rounded-sm" style={{ background: p.color }} />{p.name}: <span className="tabular font-semibold text-ink">{formatINR(p.value)}</span></p>
      ))}
    </div>
  );
}

/** Accepted value and payments received per month. Same unit, one axis; legend plus the table below. */
export function MonthlyReportChart({ rows }: { rows: Row[] }) {
  const empty = rows.every((r) => r.accepted === 0 && r.collected === 0);
  return (
    <div className="relative h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barCategoryGap="24%" barGap={2}>
          <CartesianGrid vertical={false} stroke="#E4E8F0" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: "#51607A" }} />
          <YAxis hide={empty} tickLine={false} axisLine={false} width={56} tick={{ fontSize: 11, fill: "#51607A" }} tickFormatter={(v: number) => formatINRCompact(v)} />
          <Tooltip cursor={{ fill: "#EFF5FF" }} content={<Tip />} />
          <Legend verticalAlign="top" align="right" iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12, color: "#51607A", paddingBottom: 8 }} />
          <Bar dataKey="accepted" name="Accepted value" fill="#2563EB" radius={[4, 4, 0, 0]} maxBarSize={28} />
          <Bar dataKey="collected" name="Payments received" fill="#0D9488" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
      {empty && <p className="absolute inset-0 flex items-center justify-center px-6 text-center"><span className="rounded-md bg-white px-3 py-1 text-sm text-ink-muted">Nothing accepted or received in this range.</span></p>}
    </div>
  );
}
