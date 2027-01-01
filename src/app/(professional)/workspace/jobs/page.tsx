import Link from "next/link";
import { Notice } from "@/components/marketplace/notice";
import { PageHeader, when } from "@/components/workspace/ui";
import { BookingBadge } from "@/components/ui/status-badge";
import type { BookingStatus } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { requireProfessional, listBookings } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Jobs" };
type Row = Awaited<ReturnType<typeof listBookings>>[number];
const GROUPS: [string, string[]][] = [["Upcoming", ["confirmed", "awaiting_payment", "payment_secured", "scheduled"]], ["In progress", ["in_progress", "awaiting_customer_confirmation"]], ["Completed", ["completed"]], ["Cancelled, disputed or refunded", ["cancelled", "disputed", "refunded"]]];

const btn = "inline-flex h-11 items-center rounded-control px-5 text-sm font-bold";
const NEXT: Record<string, string> = { confirmed: "Set date and time", payment_secured: "Set date and time", scheduled: "Open job", in_progress: "Update or finish job" };
function Job({ b }: { b: Row }) {
  return (
    <li className="rounded-card bg-surface p-5 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm text-ink-muted">{b.reference} · {b.customerName}</p><h3 className="text-lg font-extrabold">{b.title}</h3><p className="text-sm text-ink-muted">{b.scheduled_start ? `Scheduled ${when(b.scheduled_start)}` : "Not scheduled"}{b.agreed_amount_minor != null ? ` · ${formatMoney(b.agreed_amount_minor, b.currency)}` : ""}</p></div><BookingBadge status={b.status as BookingStatus} /></div>
      <div className="mt-4 flex flex-wrap gap-3"><Link href={`/workspace/jobs/${b.id}`} className={`${btn} bg-forest text-white hover:bg-forest-700`}>{NEXT[b.status] ?? "View job"}</Link>{b.conversation_id && <Link href={`/workspace/messages/${b.conversation_id}`} className={`${btn} text-forest ring-2 ring-inset ring-forest hover:bg-mint-100`}>Chat</Link>}</div>
    </li>
  );
}
export default async function Page() {
  await requireProfessional();
  const rows = await listBookings(GROUPS.flatMap(([, s]) => s)).catch(() => null);
  if (!rows) return <Notice title="We could not load jobs">Please try again in a moment.</Notice>;
  return (
    <div className="space-y-10"><PageHeader title="Jobs" sub="Bookings from confirmation to completion. Only the customer can confirm a job is complete." />
      {rows.length === 0 && <Notice title="No jobs yet">Approved quotations become jobs here.</Notice>}
      {GROUPS.map(([label, statuses]) => { const g = rows.filter((r) => statuses.includes(r.status)); return g.length === 0 ? null : <section key={label} aria-labelledby={`g-${label}`}><h2 id={`g-${label}`} className="mb-3 text-xl font-extrabold">{label} ({g.length})</h2><ul className="space-y-4">{g.map((b) => <Job key={b.id} b={b} />)}</ul></section>; })}
    </div>
  );
}
