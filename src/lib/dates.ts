/**
 * Date ranges for filters, computed in the organization's time zone
 * (default Asia/Kolkata) so "today" means today in India, not in UTC.
 */
export const DATE_PRESETS = [
  { value: "today", label: "Today" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "month", label: "This month" },
  { value: "year", label: "This year" },
  { value: "custom", label: "Custom range" },
] as const;
export type DatePreset = (typeof DATE_PRESETS)[number]["value"];

/** YYYY-MM-DD of `date` as seen in `timeZone`. */
export function localDate(date: Date, timeZone = "Asia/Kolkata"): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

const addDays = (ymd: string, days: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const isYmd = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** Inclusive [from, to] calendar dates for a preset. */
export function resolveRange(preset: string | undefined, from?: string, to?: string, now = new Date(), timeZone = "Asia/Kolkata") {
  const today = localDate(now, timeZone);
  const p = (DATE_PRESETS.some((x) => x.value === preset) ? preset : "30d") as DatePreset;
  switch (p) {
    case "today":
      return { preset: p, from: today, to: today };
    case "7d":
      return { preset: p, from: addDays(today, -6), to: today };
    case "month":
      return { preset: p, from: `${today.slice(0, 7)}-01`, to: today };
    case "year":
      return { preset: p, from: `${today.slice(0, 4)}-01-01`, to: today };
    case "custom":
      if (isYmd(from) && isYmd(to) && from <= to) return { preset: p, from, to };
      return { preset: "30d" as DatePreset, from: addDays(today, -29), to: today };
    default:
      return { preset: "30d" as DatePreset, from: addDays(today, -29), to: today };
  }
}

/** Indian financial year label for a date, e.g. 2026-27 (April to March). */
export function financialYear(ymd: string): string {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";

export const formatDateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—";

export { addDays };

/** Current time as an ISO string (helper so server components stay pure). */
export const nowIso = (): string => new Date().toISOString();

/** datetime-local value for tomorrow at `hhmm` in India time. */
export const tomorrowAt = (hhmm = "11:00"): string => `${localDate(new Date(Date.now() + 86400000))}T${hhmm}`;

/** Today's date (YYYY-MM-DD) in India time. */
export const todayLocal = (): string => localDate(new Date());

/** Whole days from now until `iso` (0 if past). */
export const daysUntil = (iso: string): number => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86400000));
