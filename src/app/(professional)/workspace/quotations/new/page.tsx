import Link from "next/link";
import { notFound } from "next/navigation";
import { QuoteBuilder, type QuoteStart } from "@/components/jobs/quote-builder";
import { Notice } from "@/components/marketplace/notice";
import { PageHeader } from "@/components/workspace/ui";
import { dayKey } from "@/lib/chat";
import type { ItemKind } from "@/lib/quotation";
import { getQuoteContext, requireProfessional } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quotation" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export default async function Page({ searchParams }: { searchParams: Promise<{ booking?: string; conversation?: string }> }) {
  const { professionalId } = await requireProfessional(); const sp = await searchParams;
  const ok = (v?: string) => (v && UUID.test(v) ? v : undefined);
  const c = await getQuoteContext(professionalId, { booking: ok(sp.booking), conversation: ok(sp.conversation) }); if (!c) notFound();
  const chat = <Link href={`/workspace/messages/${c.conversationId}`} className="inline-flex h-11 items-center text-sm font-bold text-forest">Back to chat</Link>;
  if (c.job && c.job.booking.status !== "quotation_requested") return <div className="space-y-4">{chat}<Notice title="This request is not waiting for a quotation" action={{ href: `/workspace/jobs/${c.job.booking.id}`, label: "View the job" }} /></div>;
  const q = c.job?.quotation;   // a saved draft, or the last quotation as a starting point for a new one
  const start: QuoteStart = q ? { items: q.items.map((i) => ({ kind: i.kind as ItemKind, description: i.description, quantity: String(Number(i.quantity)), price: (i.unit_price_minor / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 }) })), scope: q.scope_of_work ?? "", terms: q.terms ?? "", startDate: q.proposed_start ? dayKey(q.proposed_start) : "", finishDate: q.estimated_completion_on ?? "" }
    : { items: [{ kind: "labour", description: "", quantity: "1", price: "" }], scope: "", terms: "", startDate: "", finishDate: "" };
  const declined = c.job?.events.filter((e) => e.to_status === "quotation_requested" && e.actor_role === "customer" && e.from_status).at(-1);
  return (
    <div className="max-w-4xl">{chat}
      <PageHeader title={q?.status === "draft" ? "Finish your quotation" : "Create a quotation"} sub={`For ${c.customerName}${c.title ? `: ${c.title}` : ""}`} />
      {c.job?.booking.description && <section className="mb-6 rounded-card bg-mint-50 p-5"><h2 className="font-extrabold">What the customer asked for</h2><p className="mt-1 whitespace-pre-line">{c.job.booking.description}</p>{c.job.place && <p className="mt-2 text-sm text-ink-muted">{c.job.place}</p>}</section>}
      {declined && <p className="mb-6 rounded-2xl bg-warning/10 p-4 font-semibold">The customer declined your last quotation{declined.note ? `: ${declined.note}` : "."}</p>}
      <QuoteBuilder key={`${c.bookingId}-${q?.id}`} bookingId={c.bookingId} conversationId={c.conversationId} title={c.title} start={start} today={dayKey(new Date().toISOString())} />
    </div>
  );
}
