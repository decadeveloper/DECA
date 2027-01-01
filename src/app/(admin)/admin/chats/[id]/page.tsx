import Link from "next/link";
import { notFound } from "next/navigation";
import { card, Title } from "@/components/admin/parts";
import { when } from "@/components/customer/booking-parts";
import { Notice } from "@/components/marketplace/notice";
import { openChat } from "@/server/admin/console";
import { requireRole } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Chat" };
/** Read only. Every view is written to the activity log by the database function. */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ case?: string }> }) {
  await requireRole(["admin", "super_admin"]); const { id } = await params; if (!/^[0-9a-f-]{36}$/i.test(id)) notFound(); const k = String((await searchParams).case ?? ""); const c = await openChat(id, /^DSP-\d+$/.test(k) ? `Problem case ${k}` : "Reported chat").catch(() => undefined); if (c === null) notFound(); if (!c) return <Notice title="This chat cannot be opened">Chats open only when one was reported or has a problem case.</Notice>;
  return <div className="space-y-5"><Link href={k ? "/admin/cases" : "/admin/reports"} className="inline-flex h-11 items-center text-sm font-bold text-forest">Back</Link><Title sub="You opened this to handle a report or a problem. That is now in the activity log.">{c.customer} and {c.professional}</Title><p className="text-sm"><Link href={`/admin/people/${c.customer_id}`} className="font-bold text-forest underline">Customer account</Link> · <Link href={`/admin/people/${c.professional_user}`} className="font-bold text-forest underline">Professional account</Link></p>
    <ol className={`${card} space-y-3`}>{c.messages.map((m) => m.kind === "system" ? <li key={m.id} className="text-center text-xs font-semibold text-ink-muted">{m.body} · {when(m.created_at, true)}</li> : <li key={m.id} className={`max-w-[85%] rounded-2xl p-3 ${m.sender_id === c.customer_id ? "bg-mint-50" : "ml-auto bg-mint-100"}`}><p className="text-xs text-ink-muted"><b className="text-ink">{m.sender_id === c.customer_id ? c.customer : c.professional}</b> · {when(m.created_at, true)}</p>{m.body && <p className="mt-1 whitespace-pre-line break-words">{m.body}</p>}{m.files > 0 && <p className="mt-1 text-xs font-semibold">{m.files} {m.files === 1 ? "file" : "files"} attached</p>}</li>)}{c.messages.length === 0 && <li className="text-ink-muted">No messages.</li>}</ol></div>;
}
