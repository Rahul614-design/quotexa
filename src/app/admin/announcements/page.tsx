import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AnnouncementForm, RemoveAnnouncement } from "@/features/admin/admin-forms";
import { formatDateTime } from "@/lib/dates";
import { requirePlatformAdmin } from "@/server/auth/platform-admin";
import { createClient } from "@/server/db/server";

export const metadata = { title: "Announcements" };

export default async function AdminAnnouncements() {
  await requirePlatformAdmin();
  const { data, error } = await (await createClient()).from("platform_announcements").select("*").order("starts_at", { ascending: false }).limit(50);
  if (error) throw new Error(`Could not load announcements: ${error.message}`);
  return (
    <>
      <PageHeader title="Announcements" description="A banner at the top of the app for every signed-in user, such as planned maintenance." />
      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card><CardHeader><CardTitle>New announcement</CardTitle></CardHeader><CardContent><AnnouncementForm /></CardContent></Card>
        <Card>
          <CardHeader><CardTitle>Published</CardTitle></CardHeader>
          <CardContent className="grid gap-3 text-sm">
            {(data ?? []).length === 0 ? <p className="text-ink-muted">None yet.</p> : data!.map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-2 rounded-lg border border-line p-3">
                <div>
                  <p className="font-medium">{a.title} <Badge tone={a.level === "critical" ? "danger" : a.level === "warning" ? "warning" : "info"}>{a.level}</Badge></p>
                  <p className="whitespace-pre-line text-ink-muted">{a.body}</p>
                  <p className="mt-1 text-xs text-ink-subtle">{formatDateTime(a.starts_at)} to {a.ends_at ? formatDateTime(a.ends_at) : "until removed"}</p>
                </div>
                <RemoveAnnouncement id={a.id} />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
