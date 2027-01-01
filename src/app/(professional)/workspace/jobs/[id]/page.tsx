import Link from "next/link";
import { notFound } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { ProgressBar, QuoteView, Timeline, when } from "@/components/customer/booking-parts";
import { Changes, Updates } from "@/components/jobs/parts";
import { PhotoForm } from "@/components/jobs/photo-form";
import { ActionForm } from "@/components/onboarding/action-form";
import { BookingBadge } from "@/components/ui/status-badge";
import { clock, dayKey, quoteState } from "@/lib/chat";
import type { BookingStatus } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import { JOB_NOTE_STATUSES, jobActionsFor } from "@/lib/workspace";
import { finishJob, postUpdate, scheduleJob, withdrawQuotation } from "@/server/jobs/actions";
import { getJobExtras, markBookingSeen } from "@/server/jobs/queries";
import { updateJobStatus } from "@/server/workspace/actions";
import { CasePanel } from "@/components/cases/panel";
import { getCase } from "@/server/cases/queries";
import { PaidStatus } from "@/components/payments/parts";
import { getPaymentSummary } from "@/server/payments/queries";
import { getJob, requireProfessional } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Job" };
const card = "rounded-card bg-surface p-5 shadow-soft"; const inp = "mt-1 h-12 w-full rounded-xl border-2 border-line bg-surface px-3 text-base font-normal"; const main = "inline-flex h-12 items-center gap-2 rounded-control px-6 font-bold";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { user, professionalId } = await requireProfessional(); const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();
  const d = await getJob(professionalId, id); if (!d) notFound();
  const [x, money, kase] = await Promise.all([getJobExtras(id, user.id), getPaymentSummary(id), getCase({ booking: id }), markBookingSeen(id, user.id)]); const b = d.booking; const status = b.status as BookingStatus; const now = new Date().toISOString(); const q = d.quotation;
  const actions = jobActionsFor(status); const start = status === "scheduled" || status === "payment_secured" ? actions.find((a) => a.to === "in_progress") : undefined; const cancel = actions.find((a) => a.danger);
  const canSchedule = ["confirmed", "payment_secured", "scheduled"].includes(status); const agreed = b.agreed_amount_minor == null ? null : b.agreed_amount_minor + x.approvedChangesMinor;
  return (
    <div className="space-y-6">
      <Link href={["quotation_requested", "awaiting_approval"].includes(status) ? "/workspace/enquiries" : "/workspace/jobs"} className="inline-flex h-11 items-center text-sm font-bold text-forest">Back</Link>
      <header className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm text-ink-muted">{b.reference} · {d.customerName}</p><h1 className="text-3xl font-extrabold">{b.title}</h1></div><BookingBadge status={status} /></header>
      <div className="flex flex-wrap gap-3">{b.conversation_id && <Link href={`/workspace/messages/${b.conversation_id}`} className={`${main} bg-forest text-white hover:bg-forest-700`}><MessageCircle className="h-5 w-5" aria-hidden="true" />Chat with {d.customerName}</Link>}
        {status === "quotation_requested" && <Link href={`/workspace/quotations/new?booking=${b.id}`} className={`${main} text-forest ring-2 ring-inset ring-forest hover:bg-mint-100`}>{q?.status === "draft" ? "Finish quotation" : "Create quotation"}</Link>}</div>
      <ProgressBar status={status} />
      {status === "cancelled" && <p className="rounded-2xl bg-danger/10 p-4 font-semibold">Cancelled{b.cancel_reason ? `. Reason: ${b.cancel_reason}` : "."}</p>}
      {kase && <CasePanel c={kase} userId={user.id} side="professional" />}
      {canSchedule && <section aria-labelledby="sch" className={card}><h2 id="sch" className="text-xl font-extrabold">{status === "scheduled" ? "Change the time" : "Set the date and time"}</h2>{b.scheduled_start && <p className="mt-1 text-sm text-ink-muted">{status === "scheduled" ? "Scheduled for" : "Suggested start"}: <b className="text-ink">{when(b.scheduled_start, true)}</b></p>}
        <ActionForm action={scheduleJob} submitLabel={status === "scheduled" ? "Move the job" : "Schedule job"} secondary={status === "scheduled"} className="mt-3 space-y-4"><input type="hidden" name="id" value={b.id} /><div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-bold">Date<input name="date" type="date" required min={dayKey(now)} defaultValue={b.scheduled_start && b.scheduled_start > now ? dayKey(b.scheduled_start) : ""} className={inp} /></label><label className="text-sm font-bold">Time<input name="time" type="time" required defaultValue={b.scheduled_start ? clock(b.scheduled_start) : "09:00"} className={inp} /></label></div></ActionForm></section>}
      {start && <section className="rounded-card bg-mint-50 p-5 ring-1 ring-line"><h2 className="text-lg font-extrabold">Ready to begin?</h2><p className="mb-3 mt-1 text-sm text-ink-muted">Start the job when you begin work. The customer is told.</p><ActionForm action={updateJobStatus} submitLabel="Start job" className="space-y-3"><input type="hidden" name="id" value={b.id} /><input type="hidden" name="to" value="in_progress" /></ActionForm></section>}
      {(JOB_NOTE_STATUSES as string[]).includes(status) && status !== "awaiting_customer_confirmation" && <section aria-labelledby="pu" className={card}><h2 id="pu" className="mb-3 text-xl font-extrabold">Send a progress update</h2><PhotoForm bookingId={b.id} userId={user.id} action={postUpdate} submitLabel="Send update" label="What have you done so far?" placeholder="e.g. Old pipe removed, new one going in now" secondary /></section>}
      {status === "in_progress" && <section aria-labelledby="fin" className="rounded-card bg-mint-50 p-5 ring-1 ring-line"><h2 id="fin" className="text-xl font-extrabold">Finished the work?</h2><p className="mb-3 mt-1 text-sm text-ink-muted">Add a short note or photos. The customer then confirms the job is complete.</p><PhotoForm bookingId={b.id} userId={user.id} action={finishJob} submitLabel="Work is finished" label="Note for the customer" placeholder="e.g. Tap replaced and tested" /></section>}
      {status === "awaiting_customer_confirmation" && <p role="status" className="rounded-2xl bg-mint-50 p-4 font-semibold">Waiting for the customer to confirm the job is complete.</p>}
      {agreed != null && <p className="rounded-2xl bg-mint-50 p-4"><b>Agreed amount:</b> {formatMoney(agreed, b.currency)}{x.approvedChangesMinor !== 0 && <span className="text-sm text-ink-muted"> (original {formatMoney(b.agreed_amount_minor!, b.currency)}, changes {x.approvedChangesMinor > 0 ? "+" : "-"}{formatMoney(Math.abs(x.approvedChangesMinor), b.currency)})</span>}</p>}
      {money && agreed != null && <PaidStatus s={money} />}
      {b.agreed_amount_minor != null && <Changes list={x.changes} bookingId={b.id} currency={b.currency} other={d.customerName} canAsk={["confirmed", "awaiting_payment", "payment_secured", "scheduled", "in_progress"].includes(status)} />}
      <section aria-labelledby="req" className={card}><h2 id="req" className="text-xl font-extrabold">The request</h2>{b.description ? <p className="mt-2 whitespace-pre-line">{b.description}</p> : <p className="mt-2 text-ink-muted">Agreed in the chat.</p>}{(x.place || b.address_text) && <p className="mt-2 text-sm text-ink-muted">Location: {[b.address_text, x.place].filter(Boolean).join(", ")}</p>}</section>
      {q && <QuoteView q={q} professional />}
      {q?.status === "draft" && <p className="text-sm font-semibold text-ink-muted">This quotation is a draft. The customer cannot see it.</p>}
      {status === "awaiting_approval" && q?.status === "sent" && <section className={card}><h2 className="text-lg font-extrabold">{quoteState(q, now) === "expired" ? "This quotation has expired" : "Need to change it?"}</h2><p className="mb-3 mt-1 text-sm text-ink-muted">Withdraw it, correct it and send it again. The customer sees that it was withdrawn.</p><ActionForm action={withdrawQuotation} submitLabel="Withdraw and edit" secondary><input type="hidden" name="quotationId" value={q.id} /><input type="hidden" name="bookingId" value={b.id} /></ActionForm></section>}
      <Updates list={x.updates} title="Updates you sent" />
      <section aria-labelledby="tl"><h2 id="tl" className="mb-3 text-xl font-extrabold">History</h2><Timeline events={d.events} viewer="professional" /></section>
      {cancel && <details className="border-t border-line pt-4"><summary className="flex h-11 cursor-pointer items-center text-sm font-bold text-danger underline">{status === "quotation_requested" ? "Decline this enquiry" : "Cancel this job"}</summary><ActionForm action={updateJobStatus} submitLabel={status === "quotation_requested" ? "Decline enquiry" : "Cancel job"} secondary className="mt-2 space-y-3"><input type="hidden" name="id" value={b.id} /><input type="hidden" name="to" value="cancelled" /><label className="block text-sm font-bold">Reason (the customer will see it)<input name="note" maxLength={500} className={inp} /></label></ActionForm></details>}
    </div>
  );
}
