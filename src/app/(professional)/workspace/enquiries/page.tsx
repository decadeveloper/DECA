import Link from "next/link";
import { Notice } from "@/components/marketplace/notice";
import { PageHeader, when } from "@/components/workspace/ui";
import { BookingBadge } from "@/components/ui/status-badge";
import type { BookingStatus } from "@/lib/domain";
import { requireProfessional, listBookings } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Enquiries" };
const btn = "inline-flex h-11 items-center rounded-control px-5 text-sm font-bold";
export default async function Page() {
  await requireProfessional();
  const rows = await listBookings(["quotation_requested", "awaiting_approval"]).catch(() => null);
  if (!rows) return <Notice title="We could not load enquiries">Please try again in a moment.</Notice>;
  return (
    <div>
      <PageHeader title="Enquiries" sub="Requests from customers. Reply in the chat, then send a quotation." />
      {rows.length === 0 ? <Notice title="No enquiries yet">When a customer asks for your help, it appears here.</Notice> : <ul className="space-y-4">{rows.map((b) => (
        <li key={b.id} className="rounded-card bg-surface p-5 shadow-soft"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm text-ink-muted">{b.reference} · {b.customerName} · {when(b.created_at)}</p><h2 className="text-lg font-extrabold">{b.title}</h2>{b.description && <p className="mt-1 text-sm">{b.description}</p>}{b.address_text && <p className="mt-1 text-sm text-ink-muted">Location: {b.address_text}</p>}{b.scheduled_start && <p className="text-sm text-ink-muted">Preferred: {when(b.scheduled_start)}</p>}</div><BookingBadge status={b.status as BookingStatus} /></div>
          <div className="mt-4 flex flex-wrap gap-3">{b.status === "quotation_requested" ? <Link href={`/workspace/quotations/new?booking=${b.id}`} className={`${btn} bg-forest text-white hover:bg-forest-700`}>Create quotation</Link> : <span className="inline-flex h-11 items-center text-sm font-semibold text-ink-muted">Waiting for the customer to decide</span>}{b.conversation_id && <Link href={`/workspace/messages/${b.conversation_id}`} className={`${btn} text-forest ring-2 ring-inset ring-forest hover:bg-mint-100`}>Chat</Link>}<Link href={`/workspace/jobs/${b.id}`} className="inline-flex h-11 items-center px-2 text-sm font-bold text-forest underline">View details</Link></div>
        </li>))}</ul>}
    </div>
  );
}
