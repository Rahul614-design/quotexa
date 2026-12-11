import { formatDateTime } from "@/lib/dates";

export type TimelineItem = { id: string; at: string; title: string; detail?: string | null; actor?: string | null };

export function Timeline({ items, empty = "No activity yet." }: { items: TimelineItem[]; empty?: string }) {
  if (items.length === 0) return <p className="py-6 text-center text-sm text-ink-muted">{empty}</p>;
  return (
    <ol className="stagger relative ml-2 border-l border-line">
      {items.map((i) => (
        <li key={i.id} className="mb-5 ml-5 last:mb-0">
          <span className="absolute -left-1.5 mt-1.5 size-3 rounded-full border-2 border-white bg-brand-600" aria-hidden />
          <p className="text-sm text-ink">{i.title}</p>
          {i.detail && <p className="text-xs text-ink-muted">{i.detail}</p>}
          <p className="text-xs text-ink-subtle">{formatDateTime(i.at)}{i.actor ? ` · ${i.actor}` : ""}</p>
        </li>
      ))}
    </ol>
  );
}
