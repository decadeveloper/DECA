import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { BookingBadge } from "@/components/ui/status-badge";
import { when } from "@/components/workspace/ui";
import { CASE_LABEL, CASE_OPEN } from "@/lib/admin";
import type { BookingStatus } from "@/lib/domain";
import { formatMoney } from "@/lib/money";
import type { AdminBooking, CaseRow } from "@/server/admin/console";

const list = "divide-y divide-line overflow-hidden rounded-card bg-surface shadow-soft"; const row = "grid gap-2 p-4 hover:bg-mint-50 md:grid-cols-[1.5fr_1fr_auto] md:items-center md:gap-4";
export const CaseBadge = ({ status }: { status: string }) => <Badge tone={status === "resolved" ? "success" : status === "rejected" ? "neutral" : "warning"}>{CASE_LABEL[status] ?? status}</Badge>;
export const BookingRows = ({ rows }: { rows: AdminBooking[] }) => <ul className={list}>{rows.map((b) => <li key={b.id}><Link href={`/admin/bookings/${b.id}`} className={row}><span className="min-w-0"><b className="block truncate">{b.title}</b><span className="block truncate text-sm text-ink-muted">{b.customer} with {b.professional}</span></span><span className="text-sm">{b.agreed_minor == null ? "No price agreed" : formatMoney(b.agreed_minor, b.currency)}<span className="block text-ink-muted">{Number(b.paid_minor) > 0 ? `Paid ${formatMoney(b.paid_minor, b.currency)}` : "Not paid"} · {b.reference} · {when(b.created_at)}</span></span><BookingBadge status={b.status as BookingStatus} /></Link></li>)}</ul>;
export const CaseRows = ({ rows }: { rows: CaseRow[] }) => <ul className={list}>{rows.map((c) => <li key={c.id}><Link href={`/admin/cases/${c.id}`} className={row}><span className="min-w-0"><b className="block truncate">{c.reason}</b><span className="block truncate text-sm text-ink-muted">{c.customerName} and {c.professional_profiles?.display_name} · {c.bookings?.title}</span></span><span className="text-sm text-ink-muted">{c.reference} · {when(c.created_at)}<span className="block">{c.adminName ? `With ${c.adminName}` : CASE_OPEN.includes(c.status) ? "Nobody has taken this yet" : ""}</span></span><CaseBadge status={c.status} /></Link></li>)}</ul>;
