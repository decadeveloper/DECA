import Link from "next/link";
import { ClipboardList, FileText, MapPin } from "lucide-react";
import { quoteState, type ChatMessage } from "@/lib/chat";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

const STATE = { waiting: "Waiting for a decision", accepted: "Approved", declined: "Declined", withdrawn: "Withdrawn", expired: "Expired" } as const;
/** Booking steps inside the chat. Requests and quotations are cards; everything else is a short line in the middle. */
export function SystemMessage({ m, customer, jobHref, now }: { m: ChatMessage; customer: boolean; jobHref: string; now: string }) {
  const link = m.booking_id ? `${jobHref}/${m.booking_id}` : null;
  if (m.event === "quote" && m.quote) {
    const st = quoteState(m.quote, now); const decide = st === "waiting" && customer;
    return (
      <article className={cn("w-[17.5rem] max-w-[85%] overflow-hidden rounded-card bg-surface shadow-soft ring-1 ring-line", m.mine ? "ml-auto" : "mr-auto")}>
        <p className="flex items-center gap-2 bg-mint px-4 py-2 text-sm font-extrabold text-forest"><FileText className="h-4 w-4" aria-hidden="true" />Quotation</p>
        <div className="p-4"><p className="font-semibold">{m.job?.title}</p><p className="mt-1 text-2xl font-extrabold text-forest">{formatMoney(m.quote.total_minor, m.quote.currency)}</p>
          <p className={cn("mt-1 text-sm font-semibold", st === "accepted" ? "text-success" : st === "waiting" ? "text-ink-muted" : "text-danger")}>{decide ? "Waiting for your decision" : STATE[st]}</p>
          {link && <Link href={link} className={cn("mt-3 flex h-11 items-center justify-center rounded-control text-sm font-bold", decide ? "bg-forest text-white hover:bg-forest-700" : "text-forest ring-2 ring-inset ring-forest hover:bg-mint-50")}>{decide ? "View and decide" : "View quotation"}</Link>}</div>
      </article>);
  }
  if (m.event === "request" && m.job) return (
    <article className={cn("w-[17.5rem] max-w-[85%] rounded-card bg-surface p-4 shadow-soft ring-1 ring-line", m.mine ? "ml-auto" : "mr-auto")}>
      <p className="flex items-center gap-2 text-sm font-bold text-forest-700"><ClipboardList className="h-4 w-4" aria-hidden="true" />Job request</p>
      <p className="mt-1 font-extrabold">{m.job.title}</p>{m.job.description && <p className="mt-1 line-clamp-4 whitespace-pre-line text-sm">{m.job.description}</p>}
      {m.job.place && <p className="mt-2 flex items-start gap-1.5 text-sm text-ink-muted"><MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{m.job.place}</p>}
      {link && <Link href={link} className="mt-2 inline-flex h-11 items-center text-sm font-bold text-forest underline">View job</Link>}
    </article>);
  const line = <span className="inline-block max-w-[90%] rounded-2xl bg-mint-100 px-3.5 py-1.5 text-center text-xs font-semibold text-forest">{m.body}</span>;
  return <p className="text-center">{link ? <Link href={link}>{line}</Link> : line}</p>;
}
