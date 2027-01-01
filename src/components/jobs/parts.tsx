import { ActionForm } from "@/components/onboarding/action-form";
import { Badge } from "@/components/ui/badge";
import { when } from "@/components/customer/booking-parts";
import { formatMoney } from "@/lib/money";
import type { ChangeRequest, JobUpdate } from "@/server/jobs/queries";
import { answerChange, requestChange } from "@/server/jobs/actions";

export function Updates({ list, title }: { list: JobUpdate[]; title: string }) {
  if (list.length === 0) return null;
  return (
    <section aria-labelledby="upd" className="rounded-card bg-surface p-5 shadow-soft"><h2 id="upd" className="text-xl font-extrabold">{title}</h2>
      <ul className="mt-3 divide-y divide-line">{list.map((u) => <li key={u.id} className="py-3"><p className="text-xs text-ink-muted">{when(u.created_at, true)}{u.done && <b className="text-success"> · Work finished</b>}</p>{u.message && <p className="mt-1 whitespace-pre-line">{u.message}</p>}
        {u.photos.length > 0 && <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">{u.photos.map((p, i) => <a key={p} href={p} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={p} alt={`Job photo ${i + 1}`} loading="lazy" className="aspect-square w-full rounded-2xl object-cover" /></a>)}</div>}</li>)}</ul></section>
  );
}
const inp = "mt-1 w-full rounded-xl border-2 border-line bg-surface px-3 py-2 text-base font-normal";
/** Changes to an agreed job. The original agreement never changes; accepted changes are added beside it. */
export function Changes({ list, bookingId, canAsk, currency, other }: { list: ChangeRequest[]; bookingId: string; canAsk: boolean; currency: string; other: string }) {
  if (!canAsk && list.length === 0) return null;
  const amount = (c: ChangeRequest) => (c.amount_delta_minor === 0 ? "No price change" : `${c.amount_delta_minor > 0 ? "Adds" : "Takes off"} ${formatMoney(Math.abs(c.amount_delta_minor), currency)}`);
  return (
    <section aria-labelledby="chg" className="rounded-card bg-surface p-5 shadow-soft"><h2 id="chg" className="text-xl font-extrabold">Changes to the job</h2>
      {list.length > 0 && <ul className="mt-3 divide-y divide-line">{list.map((c) => <li key={c.id} className="py-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="font-semibold">{c.description}</p><p className="text-sm text-ink-muted">{amount(c)} · asked by {c.mine ? "you" : other}</p></div><Badge tone={c.status === "approved" ? "success" : c.status === "rejected" ? "danger" : "warning"}>{c.status === "approved" ? "Accepted" : c.status === "rejected" ? "Declined" : "Waiting"}</Badge></div>
        {c.status === "pending" && !c.mine && <div className="mt-3 flex gap-3"><ActionForm action={answerChange} submitLabel="Accept"><input type="hidden" name="id" value={c.id} /><input type="hidden" name="answer" value="yes" /></ActionForm><ActionForm action={answerChange} submitLabel="Decline" secondary><input type="hidden" name="id" value={c.id} /><input type="hidden" name="answer" value="no" /></ActionForm></div>}</li>)}</ul>}
      {canAsk && <details className="mt-2"><summary className="flex h-11 cursor-pointer items-center text-sm font-bold text-forest underline">Ask for a change</summary>
        <ActionForm action={requestChange} submitLabel="Send to the other person" className="mt-2 space-y-3"><input type="hidden" name="id" value={bookingId} />
          <label className="block text-sm font-bold">What should change?<textarea name="description" required minLength={5} maxLength={1000} rows={2} className={inp} /></label>
          <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-bold">Price<select name="direction" className={`${inp} h-12`}><option value="none">Stays the same</option><option value="more">Goes up by</option><option value="less">Comes down by</option></select></label><label className="block text-sm font-bold">Amount in naira (if it changes)<input name="amount" inputMode="decimal" className={`${inp} h-12`} placeholder="5,000" /></label></div></ActionForm></details>}
    </section>
  );
}
