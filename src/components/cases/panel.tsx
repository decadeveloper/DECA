import { when } from "@/components/customer/booking-parts";
import { PhotoForm } from "@/components/jobs/photo-form";
import { CASE_OPEN, OUTCOMES } from "@/lib/admin";
import { formatMoney } from "@/lib/money";
import { replyToCase } from "@/server/cases/actions";
import type { Case } from "@/server/cases/queries";

/** What the customer or the professional sees about a problem on their booking. */
export function CasePanel({ c, userId, side }: { c: Case; userId: string; side: "customer" | "professional" }) {
  const open = CASE_OPEN.includes(c.status); const mine = c.status === `awaiting_${side}_response`; const files = c.files.filter((f) => f.url);
  const line = !open ? null : mine ? "DECA needs your answer." : c.status === "resolution_proposed" ? "DECA suggested a way forward. Tell us what you think." : c.status.startsWith("awaiting_") ? "DECA is waiting for the other side." : c.status === "submitted" ? "DECA has received this and will look at it." : "DECA is looking at this.";
  return <section aria-labelledby="case" className={`rounded-card p-5 ${open ? "bg-warning/10" : "bg-surface shadow-soft"}`}><h2 id="case" className="text-xl font-extrabold">Problem reported ({c.reference})</h2><p className="mt-1">{c.reason}</p>{c.description && side === "customer" && <p className="mt-1 whitespace-pre-line text-sm">{c.description}</p>}{line && <p role="status" className="mt-2 font-bold">{line}</p>}
    {!open && <div className="mt-3 rounded-2xl bg-mint-50 p-4"><p className="font-extrabold">DECA&apos;s decision: {OUTCOMES.find((o) => o.key === c.resolution_type)?.label ?? "Closed"}{c.refund_amount_minor ? `. Refund ${formatMoney(c.refund_amount_minor)}` : ""}</p><p className="mt-1 whitespace-pre-line">{c.resolution_notes}</p></div>}
    {c.messages.length > 0 && <ul className="mt-4 space-y-2">{c.messages.map((m) => <li key={m.id} className={`max-w-[90%] rounded-2xl p-3 ${m.author_id === userId ? "ml-auto bg-mint-100" : "bg-surface ring-1 ring-line"}`}><p className="text-xs text-ink-muted"><b className="text-ink">{m.author_id === userId ? "You" : "DECA"}</b> · {when(m.created_at, true)}</p><p className="mt-1 whitespace-pre-line">{m.body}</p></li>)}</ul>}
    {files.length > 0 && <ul className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">{files.map((f, i) => <li key={f.id} className="text-xs text-ink-muted"><a href={f.url!} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={f.url!} alt={`Evidence photo ${i + 1}`} className="aspect-square w-full rounded-2xl object-cover" /></a>{f.uploaded_by === userId ? "You" : "Other side"}</li>)}</ul>}
    {open && <div className="mt-4 border-t border-line pt-4"><PhotoForm bookingId={c.id} userId={userId} bucket="dispute-evidence" action={replyToCase} submitLabel="Send to DECA" label={mine ? "Your answer" : "Add something for DECA"} placeholder="What happened?" secondary={!mine} /><p className="mt-2 text-sm text-ink-muted">Only DECA reads your message. The other side can see photos you add.</p></div>}</section>;
}
