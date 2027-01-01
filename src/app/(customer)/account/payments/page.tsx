import Link from "next/link";
import { Notice } from "@/components/marketplace/notice";
import { Badge } from "@/components/ui/badge";
import { PageHeader, when } from "@/components/workspace/ui";
import { formatMoney } from "@/lib/money";
import { PAYMENT_LABEL, tone } from "@/lib/payments";
import { requireCustomer } from "@/server/customer/queries";
import { listMyPayments } from "@/server/payments/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Payments" };
export default async function Page() {
  const user = await requireCustomer(); const rows = await listMyPayments(user.id).catch(() => null);
  return <div className="space-y-6"><PageHeader title="Payments" sub="Everything you have paid through DECA, with receipts." />
    {!rows ? <Notice title="We could not load your payments">Please try again in a moment.</Notice> : rows.length === 0 ? <Notice title="No payments yet" action={{ href: "/account/bookings", label: "See bookings" }}>You pay from the booking, after you approve a quotation.</Notice> :
      <ul className="divide-y divide-line rounded-card bg-surface px-5 shadow-soft">{rows.map((p) => <li key={p.id}><Link href={`/account/payments/${p.id}`} className="flex flex-wrap items-center justify-between gap-3 py-4"><span className="min-w-0"><b className="block truncate">{p.bookings?.title ?? "Booking"}</b><span className="text-sm text-ink-muted">{when(p.paid_at)}</span></span><span className="flex items-center gap-2"><b>{formatMoney(p.amount_minor, p.currency)}</b>{p.is_sandbox && <Badge tone="warning">Test</Badge>}<Badge tone={tone(p.status)}>{PAYMENT_LABEL[p.status] ?? p.status}</Badge></span></Link></li>)}</ul>}</div>;
}
