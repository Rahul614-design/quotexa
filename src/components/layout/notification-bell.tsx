"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { markAllNotificationsRead } from "@/server/actions/notifications";

export type NotificationItem = { id: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string };

const timeAgo = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

export function NotificationBell({ items }: { items: NotificationItem[] }) {
  const unread = items.filter((i) => !i.readAt).length;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="relative rounded-lg p-2 text-ink-muted hover:bg-canvas hover:text-ink" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
        <Bell className="size-5" />
        {unread > 0 && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-brand-600" aria-hidden />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <div className="flex items-center justify-between">
          <DropdownMenuLabel>Notifications</DropdownMenuLabel>
          {unread > 0 && (
            <form action={markAllNotificationsRead}>
              <button type="submit" className="px-2 text-xs text-brand-600 hover:underline">Mark all as read</button>
            </form>
          )}
        </div>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-ink-muted">You’re all caught up.</p>
        ) : (
          items.map((n) => (
            <DropdownMenuItem key={n.id} asChild>
              <Link href={n.link ?? "/dashboard"} className="flex flex-col items-start gap-0.5">
                <span className={n.readAt ? "text-ink-muted" : "font-medium text-ink"}>{n.title}</span>
                {n.body && <span className="line-clamp-2 text-xs text-ink-muted">{n.body}</span>}
                <span className="text-[11px] text-ink-subtle">{timeAgo(n.createdAt)}</span>
              </Link>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
