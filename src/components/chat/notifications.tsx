import Link from "next/link";
import { Notice } from "@/components/marketplace/notice";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/workspace/ui";
import { dayLabel, clock } from "@/lib/chat";
import { markNotificationsRead } from "@/server/chat/actions";
import { listNotifications, type NotificationRow } from "@/server/chat/queries";

function target(n: NotificationRow, base: "/account" | "/workspace"): string {
  if (n.data.conversation_id) return `${base}/messages/${n.data.conversation_id}`;
  if (n.data.booking_id) return base === "/account" ? `/account/bookings/${n.data.booking_id}` : `/workspace/jobs/${n.data.booking_id}`;
  return n.type === "verification" ? "/workspace/verification" : n.type === "review" ? "/workspace/reviews" : base;
}
export async function Notifications({ userId, base }: { userId: string; base: "/account" | "/workspace" }) {
  const rows = await listNotifications(userId).catch(() => null); const now = new Date().toISOString();
  if (!rows) return <Notice title="We could not load notifications">Please try again in a moment.</Notice>;
  return (
    <div><PageHeader title="Notifications">{rows.some((r) => !r.read_at) && <form action={markNotificationsRead}><Button size="sm" variant="secondary">Mark all as read</Button></form>}</PageHeader>
      {rows.length === 0 ? <Notice title="Nothing yet">Messages, quotations and booking updates will appear here.</Notice> : <ul className="divide-y divide-line overflow-hidden rounded-card bg-surface shadow-soft">{rows.map((n) => (
        <li key={n.id}><Link href={target(n, base)} className={`flex items-start justify-between gap-4 px-5 py-4 hover:bg-mint-50 ${n.read_at ? "" : "bg-mint-50"}`}><span className="min-w-0"><span className={n.read_at ? "font-semibold" : "font-extrabold"}>{n.title}{!n.read_at && <span className="sr-only"> (new)</span>}</span>{n.body && <span className="block truncate text-sm text-ink-muted">{n.body}</span>}</span><time dateTime={n.created_at} className="shrink-0 text-right text-xs text-ink-muted">{dayLabel(n.created_at, now)}<br />{clock(n.created_at)}</time></Link></li>))}</ul>}
    </div>
  );
}
