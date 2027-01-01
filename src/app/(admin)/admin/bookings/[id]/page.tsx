import Link from "next/link";
import { notFound } from "next/navigation";
import { btn, Card, Facts, Hide, Id, inp, More, Title } from "@/components/admin/parts";
import { CaseBadge } from "@/components/admin/rows";
import { ProgressBar, QuoteView, when } from "@/components/customer/booking-parts";
import { Changes, Updates } from "@/components/jobs/parts";
import { ActionForm } from "@/components/onboarding/action-form";
import { Badge } from "@/components/ui/badge";
import { BookingBadge } from "@/components/ui/status-badge";
import { BOOKING_LABEL, type BookingStatus } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { PAYMENT_LABEL, REFUND_LABEL, tone } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";
import { names } from "@/server/admin/console";
import { moveBooking } from "@/server/admin/console-actions";
import { requireRole } from "@/server/auth/session";
import { getCase } from "@/server/cases/queries";
import { getJobExtras } from "@/server/jobs/queries";
import { getPaymentSummary } from "@/server/payments/queries";
import { getJob } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Booking" };
const ACTOR: Record<string, string> = { customer: "Customer", professional: "Professional", admin: "DECA", system: "Automatic" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole(["admin", "super_admin"]); const { id } = await params; if (!/^[0-9a-f-]{36}$/i.test(id)) notFound(); const sb = await createClient();
  const { data: head } = await sb.from("bookings").select("professional_id,customer_id,professional_profiles(user_id,display_name)").eq("id", id).maybeSingle(); if (!head) notFound(); const h = head as unknown as { professional_id: string; customer_id: string; professional_profiles: { user_id: string; display_name: string } | null };
  const [d, x, money, kase, who] = await Promise.all([getJob(h.professional_id, id), getJobExtras(id, me.id), getPaymentSummary(id), getCase({ booking: id }), names([h.customer_id])]); if (!d) notFound(); const b = d.booking, status = b.status as BookingStatus; const customer = who.get(h.customer_id) ?? "Customer";
  const canCancel = ["pending", "quotation_requested", "awaiting_approval", "confirmed", "awaiting_payment", "payment_secured", "scheduled", "in_progress"].includes(status);
  return <div className="space-y-6"><Link href="/admin/bookings" className="inline-flex h-11 items-center text-sm font-bold text-forest">Back to bookings</Link>
    <div className="flex flex-wrap items-start justify-between gap-3"><Title sub={b.reference}>{b.title}</Title><BookingBadge status={status} /></div><ProgressBar status={status} />
    {kase && <Link href={`/admin/cases/${kase.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-warning/10 p-4 font-bold hover:bg-warning/20"><span>Problem {kase.reference}: {kase.reason}</span><CaseBadge status={kase.status} /></Link>}
    <div className="grid gap-6 md:grid-cols-2"><Card id="wh" title="Details"><Facts rows={[["Customer", <Link key="c" href={`/admin/people/${h.customer_id}`} className="text-forest underline">{customer}</Link>], ["Professional", <Link key="p" href={`/admin/people/${h.professional_profiles?.user_id}`} className="text-forest underline">{h.professional_profiles?.display_name}</Link>], ["Requested", when(b.created_at, true)], ["Date of work", when(b.scheduled_start, true)], ["Location", [b.address_text, x.place].filter(Boolean).join(", ")]]} />{b.description && <p className="mt-3 whitespace-pre-line text-sm">{b.description}</p>}{b.cancel_reason && <p className="mt-3 text-sm"><b>Cancelled:</b> {b.cancel_reason}</p>}</Card>
      <Card id="mo" title="Payment">{!money || b.agreed_amount_minor == null ? <p className="text-ink-muted">No price agreed yet.</p> : <><Facts rows={[["Agreed price", formatMoney(money.total_minor, b.currency)], ["Paid", formatMoney(money.paid_minor, b.currency)], ["Refunded", money.refunded_minor ? formatMoney(money.refunded_minor, b.currency) : ""]]} /><ul>{money.payments.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span>{when(p.paid_at, true)} · <b>{formatMoney(p.amount_minor, b.currency)}</b></span><span className="flex gap-2">{p.is_sandbox && <Badge tone="warning">Test</Badge>}<Badge tone={tone(p.status)}>{PAYMENT_LABEL[p.status]}</Badge></span></li>)}{money.refunds.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span>Refund · <b>{formatMoney(r.amount_minor, b.currency)}</b> · {r.reason}</span><Badge tone={tone(r.status)}>{REFUND_LABEL[r.status]}</Badge></li>)}</ul>{money.refunds.some((r) => ["requested", "approved", "processing"].includes(r.status)) && <Link href="/admin/payments" className={btn}>Go to refunds</Link>}</>}</Card></div>
    {d.quotation && <QuoteView q={d.quotation} professional />}<Changes list={x.changes} bookingId={id} currency={b.currency} other="one side" canAsk={false} /><Updates list={x.updates} title="Work updates and photos" />
    <Card id="ev" title="History"><ul className="divide-y divide-line">{[...d.events].reverse().map((e, i) => <li key={i} className="py-2"><b>{BOOKING_LABEL[e.to_status as BookingStatus]}</b> · {ACTOR[e.actor_role] ?? e.actor_role}<span className="block text-sm text-ink-muted">{when(e.created_at, true)}{e.note ? ` · ${e.note}` : ""}</span></li>)}</ul></Card>
    {(canCancel || status === "awaiting_customer_confirmation") && <Card id="do" title="Step in"><p className="text-sm text-ink-muted">Use this when one side cannot act. Both sides see your reason.</p>{status === "awaiting_customer_confirmation" && <More label="Mark the job as complete"><ActionForm action={moveBooking} submitLabel="Mark as complete" className="max-w-xl space-y-3"><Id v={id} /><Hide name="to" v="completed" /><label className="block text-sm font-bold">Reason<input name="note" required minLength={5} maxLength={500} className={inp} /></label></ActionForm></More>}{canCancel && <More label="Cancel this booking" danger><ActionForm action={moveBooking} submitLabel="Cancel booking" secondary className="max-w-xl space-y-3"><Id v={id} /><Hide name="to" v="cancelled" /><label className="block text-sm font-bold">Reason<input name="note" required minLength={5} maxLength={500} className={inp} /></label></ActionForm></More>}</Card>}</div>;
}
