import { btn, inp, Pager, Title } from "@/components/admin/parts";
import { BookingRows } from "@/components/admin/rows";
import { Notice } from "@/components/marketplace/notice";
import { pageOf } from "@/lib/admin";
import { BOOKING_LABEL } from "@/lib/domain";
import { listAdminBookings, PAGE } from "@/server/admin/console";
import { requireRole } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bookings" };
export default async function Page({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string }> }) {
  await requireRole(["admin", "super_admin"]); const sp = await searchParams; const status = sp.status === "active" || (sp.status && sp.status in BOOKING_LABEL) ? sp.status : "all"; const q = String(sp.q ?? "").slice(0, 80); const page = pageOf(sp.page);
  const rows = await listAdminBookings(status, q, page).catch((e) => { console.error(e); return null; }); const total = Number(rows?.[0]?.total_count ?? 0);
  return <div className="space-y-5"><Title>Bookings</Title><form className="grid items-end gap-3 sm:grid-cols-[1fr_14rem_auto]"><label className="text-sm font-bold">Search by customer, professional, job or number<input name="q" type="search" defaultValue={q} className={inp} /></label><label className="text-sm font-bold">Status<select name="status" defaultValue={status} className={inp}><option value="all">All</option><option value="active">All active</option>{Object.entries(BOOKING_LABEL).filter(([k]) => !["pending", "quotation_sent", "awaiting_payment"].includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label><button className={btn}>Search</button></form>
    {!rows ? <Notice title="We could not load bookings">Please try again in a moment.</Notice> : rows.length === 0 ? <Notice title="No bookings match">Try a different search or status.</Notice> : <><p className="text-sm font-semibold text-ink-muted">{total} found</p><BookingRows rows={rows} /><Pager page={page} total={total} size={PAGE} href={(n) => `/admin/bookings?${new URLSearchParams({ status, q, page: String(n) })}`} /></>}</div>;
}
