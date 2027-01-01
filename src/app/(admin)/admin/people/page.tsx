import Link from "next/link";
import { btn, inp, Pager, Tabs, Title } from "@/components/admin/parts";
import { Notice } from "@/components/marketplace/notice";
import { Badge } from "@/components/ui/badge";
import { when } from "@/components/workspace/ui";
import { pageOf } from "@/lib/admin";
import { listPeople, PAGE } from "@/server/admin/console";
import { requireRole } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "People" };
const ROLES = [{ key: "customer", label: "Customers" }, { key: "professional", label: "Professionals" }, { key: "team", label: "DECA team" }] as const;
export default async function Page({ searchParams }: { searchParams: Promise<{ role?: string; status?: string; q?: string; page?: string }> }) {
  await requireRole(["admin", "super_admin"]); const sp = await searchParams; const role = ROLES.find((r) => r.key === sp.role)?.key ?? "customer"; const status = sp.status === "suspended" ? "suspended" : null; const q = String(sp.q ?? "").slice(0, 80); const page = pageOf(sp.page);
  const rows = await listPeople(role, status, q, page).catch((e) => { console.error(e); return null; }); const href = (o: Record<string, string>) => `/admin/people?${new URLSearchParams(Object.entries({ role, status: status ?? "", q, ...o }).filter(([, v]) => v))}`; const total = Number(rows?.[0]?.total_count ?? 0);
  return <div className="space-y-5"><Title sub="Find anyone, see their history, and suspend an account when it is justified.">People</Title><Tabs items={ROLES} current={role} href={(k) => href({ role: k })} />
    <form className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]"><input type="hidden" name="role" value={role} /><label className="text-sm font-bold">Search by name, email or phone<input name="q" type="search" defaultValue={q} className={inp} /></label><label className="text-sm font-bold">Account<select name="status" defaultValue={status ?? ""} className={inp}><option value="">All</option><option value="suspended">Suspended</option></select></label><button className={btn}>Search</button></form>
    {!rows ? <Notice title="We could not load people">Please try again in a moment.</Notice> : rows.length === 0 ? <Notice title="Nobody matches">Try a different name or clear the filter.</Notice> : <><p className="text-sm font-semibold text-ink-muted">{total} found</p><ul className="divide-y divide-line overflow-hidden rounded-card bg-surface shadow-soft">{rows.map((r) => <li key={r.id}><Link href={`/admin/people/${r.id}`} className="grid gap-1 p-4 hover:bg-mint-50 md:grid-cols-[1.5fr_1fr_auto] md:items-center md:gap-4"><span className="min-w-0"><b className="block truncate">{r.display_name || r.full_name || "No name yet"}</b><span className="block truncate text-sm text-ink-muted">{r.email}</span></span><span className="text-sm text-ink-muted">{r.bookings} {Number(r.bookings) === 1 ? "booking" : "bookings"}{Number(r.cases) > 0 ? ` · ${r.cases} ${Number(r.cases) === 1 ? "problem" : "problems"}` : ""}<span className="block">Joined {when(r.created_at)}</span></span><span className="flex gap-2">{r.role === "super_admin" && <Badge>Super admin</Badge>}<Badge tone={r.status === "active" ? "success" : "danger"}>{r.status === "active" ? "Active" : "Suspended"}</Badge></span></Link></li>)}</ul><Pager page={page} total={total} size={PAGE} href={(n) => href({ page: String(n) })} /></>}</div>;
}
