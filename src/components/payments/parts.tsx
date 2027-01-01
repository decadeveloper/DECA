import Link from "next/link";
import { ActionForm } from "@/components/onboarding/action-form";
import { Badge } from "@/components/ui/badge";
import { when } from "@/components/workspace/ui";
import { formatMoney } from "@/lib/money";
import { PAYMENT_LABEL, REFUND_LABEL, tone, type PaymentSummary } from "@/lib/payments";
import { askRefund, checkMyPayment, payBooking } from "@/server/payments/actions";

const inp = "mt-1 w-full rounded-xl border-2 border-line bg-surface px-3 py-2 text-base font-normal"; const row = "flex items-baseline justify-between gap-4 py-2";
export const TestNote = () => <p className="rounded-2xl bg-warning/10 p-3 text-sm font-semibold">Test mode. No real money moves. Use a Paystack test card.</p>;

/** The customer's view of a booking's money. */
export function PayCard({ s, bookingId, ready, sandbox, result, ended }: { s: PaymentSummary; bookingId: string; ready: boolean; sandbox: boolean; result?: string; ended: boolean }) {
  const pay = s.due_minor + s.fee_minor; const last = s.payments[0];
  return (
    <section aria-labelledby="pay" className="rounded-card bg-surface p-5 shadow-soft"><h2 id="pay" className="text-xl font-extrabold">Payment</h2>
      {result === "done" && last && <p role="status" className="mt-3 rounded-2xl bg-success/15 p-4 font-semibold text-success">Payment received. Thank you.</p>}
      {result === "waiting" && !(last && s.due_minor === 0) && <p role="status" className="mt-3 rounded-2xl bg-warning/10 p-4 font-semibold">Paystack has not confirmed this payment yet. Press Check payment in a moment, and do not pay twice.</p>}
      {result === "failed" && s.can_pay && <p role="status" className="mt-3 rounded-2xl bg-danger/10 p-4 font-semibold">That payment did not go through. You can try again.</p>}
      <dl className="mt-2 divide-y divide-line">
        <div className={row}><dt>Agreed price</dt><dd className="font-bold">{formatMoney(s.total_minor, s.currency)}</dd></div>
        {s.paid_minor > 0 && <div className={row}><dt>Paid</dt><dd className="font-bold">{formatMoney(s.paid_minor, s.currency)}</dd></div>}
        {s.refunded_minor > 0 && <div className={row}><dt>Refunded</dt><dd className="font-bold">{formatMoney(s.refunded_minor, s.currency)}</dd></div>}
        {s.can_pay && s.fee_minor > 0 && <div className={row}><dt>DECA service fee</dt><dd className="font-bold">{formatMoney(s.fee_minor, s.currency)}</dd></div>}
        {s.can_pay && <div className={`${row} text-lg`}><dt className="font-extrabold">To pay</dt><dd className="font-extrabold">{formatMoney(pay, s.currency)}</dd></div>}
      </dl>
      {s.can_pay && (ready ? <div className="mt-3 space-y-3">{sandbox && <TestNote />}<ActionForm action={payBooking} submitLabel={`Pay ${formatMoney(pay, s.currency)}`} className="space-y-3"><input type="hidden" name="id" value={bookingId} /></ActionForm><p className="text-sm text-ink-muted">You pay on Paystack&apos;s page. DECA never sees your card details.</p></div>
        : <p className="mt-3 rounded-2xl bg-mint-50 p-4 text-sm">Online payment is not open yet. We will tell you when you can pay here.</p>)}
      {s.open_reference && ready && <div className="mt-4 border-t border-line pt-4"><p className="mb-2 text-sm text-ink-muted">Already paid but it does not show here?</p><ActionForm action={checkMyPayment} submitLabel="Check payment" secondary className="space-y-2"><input type="hidden" name="id" value={bookingId} /></ActionForm></div>}
      {s.payments.length > 0 && <><h3 className="mt-5 font-extrabold">Receipts</h3><ul className="divide-y divide-line">{s.payments.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{when(p.paid_at)} · <b>{formatMoney(p.amount_minor, s.currency)}</b></span><span className="flex items-center gap-2">{p.is_sandbox && <Badge tone="warning">Test</Badge>}<Badge tone={tone(p.status)}>{PAYMENT_LABEL[p.status] ?? p.status}</Badge><Link href={`/account/payments/${p.id}`} className="inline-flex h-11 items-center px-2 text-sm font-bold text-forest underline">Receipt</Link></span></li>)}</ul></>}
      <Refunds s={s} />
      {s.refundable_minor > 0 && !s.refunds.some((r) => ["requested", "approved", "processing"].includes(r.status)) && <details className="mt-3"><summary className="flex h-11 cursor-pointer items-center text-sm font-bold text-forest underline">Ask for a refund</summary>
        <ActionForm action={askRefund} submitLabel="Send request" secondary className="mt-2 space-y-3"><input type="hidden" name="id" value={bookingId} /><label className="block text-sm font-bold">Why are you asking?<textarea name="reason" required minLength={5} maxLength={500} rows={2} className={inp} /></label><label className="block text-sm font-bold">Amount in naira<input name="amount" inputMode="decimal" className={`${inp} h-12`} placeholder={`Leave empty for all of it (${formatMoney(s.refundable_minor, s.currency)})`} /></label><p className="text-sm text-ink-muted">DECA reviews each request.{ended ? "" : " Asking for a refund does not cancel the booking."}</p></ActionForm></details>}
    </section>
  );
}
function Refunds({ s }: { s: PaymentSummary }) {
  if (s.refunds.length === 0) return null;
  return <><h3 className="mt-5 font-extrabold">Refunds</h3><ul className="divide-y divide-line">{s.refunds.map((r) => <li key={r.id} className="py-2"><div className="flex flex-wrap items-center justify-between gap-2"><span>{when(r.created_at)} · <b>{formatMoney(r.amount_minor, s.currency)}</b></span><Badge tone={tone(r.status)}>{REFUND_LABEL[r.status] ?? r.status}</Badge></div><p className="text-sm text-ink-muted">{r.reason}</p>{r.note && <p className="text-sm"><b>DECA:</b> {r.note}</p>}</li>)}</ul></>;
}
/** The professional's view: paid or not, and how much. */
export function PaidStatus({ s }: { s: PaymentSummary }) {
  const test = s.payments.some((p) => p.is_sandbox); const text = s.paid_minor === 0 ? "The customer has not paid yet." : s.due_minor > 0 ? `The customer has paid ${formatMoney(s.paid_minor, s.currency)}. ${formatMoney(s.due_minor, s.currency)} is still to be paid.` : "The customer has paid in full.";
  return <section aria-labelledby="pay" className="rounded-card bg-surface p-5 shadow-soft"><div className="flex flex-wrap items-center justify-between gap-2"><h2 id="pay" className="text-xl font-extrabold">Payment</h2><span className="flex gap-2">{test && <Badge tone="warning">Test</Badge>}<Badge tone={s.paid_minor > 0 && s.due_minor === 0 ? "success" : "warning"}>{s.paid_minor === 0 ? "Not paid" : s.due_minor > 0 ? "Part paid" : "Paid"}</Badge></span></div><p className="mt-2">{s.total_minor > 0 && s.payments.length > 0 && s.paid_minor === 0 ? "The payment was refunded." : text}</p><Refunds s={s} /></section>;
}
