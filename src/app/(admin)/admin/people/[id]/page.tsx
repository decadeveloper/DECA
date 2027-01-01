import Link from "next/link";
import { notFound } from "next/navigation";
import { btn, Card, Facts, Hide, Id, inp, More, Title } from "@/components/admin/parts";
import { BookingRows, CaseRows } from "@/components/admin/rows";
import { ActionForm } from "@/components/onboarding/action-form";
import { Badge } from "@/components/ui/badge";
import { when } from "@/components/workspace/ui";
import { describeLog, lagosDay } from "@/lib/admin";
import { VERIFICATION_LABEL, type VerificationStatus } from "@/lib/domain";
import { setAccountStatus, setSponsored } from "@/server/admin/console-actions";
import { getPerson } from "@/server/admin/console";
import { requireRole } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account" };
const ROLE: Record<string, string> = { customer: "Customer", professional: "Professional", admin: "Administrator", super_admin: "Super admin" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole(["admin", "super_admin"]); const { id } = await params; if (!/^[0-9a-f-]{36}$/i.test(id)) notFound(); const d = await getPerson(id); if (!d) notFound();
  const p = d.person, active = p.status === "active"; const staff = p.role === "admin" || p.role === "super_admin"; const can = p.id !== me.id && (!staff || me.role === "super_admin"); const sponsored = !!d.pro?.is_featured && (!d.pro.featured_until || new Date(d.pro.featured_until) > new Date());
  return <div className="space-y-6"><Link href={`/admin/people?role=${staff ? "team" : p.role}`} className="inline-flex h-11 items-center text-sm font-bold text-forest">Back to people</Link>
    <div className="flex flex-wrap items-start justify-between gap-3"><Title sub={ROLE[p.role]}>{d.pro?.display_name || p.full_name || "No name yet"}</Title><Badge tone={active ? "success" : "danger"}>{active ? "Active" : "Suspended"}</Badge></div>
    <div className="grid gap-6 md:grid-cols-2"><Card id="acc" title="Account"><Facts rows={[["Name", p.full_name], ["Email", p.email], ["Phone", p.phone], ["Location", d.place], ["Joined", when(p.created_at)]]} /></Card>
      {d.pro ? <Card id="pro" title="Professional profile"><Facts rows={[["Verification", VERIFICATION_LABEL[d.pro.verification_status as VerificationStatus]], ["Visible to customers", d.pro.is_listed ? "Yes" : "No"], ["Completed jobs", d.pro.completed_jobs], ["Rating", d.pro.review_count ? `${d.pro.rating_avg} from ${d.pro.review_count}` : "No reviews yet"], ["Sponsored", sponsored ? `Until ${when(d.pro.featured_until && new Date(Date.parse(d.pro.featured_until) - 1).toISOString()) || "stopped"}` : "No"]]} /><div className="mt-3 flex flex-wrap gap-3">{d.applicationId && <Link href={`/admin/verification/${d.applicationId}`} className={btn}>Application</Link>}{d.pro.is_listed && <Link href={`/professionals/${d.pro.slug}`} className={btn}>Public profile</Link>}</div>
        {d.pro.verification_status === "approved" && <More label={sponsored ? "Change sponsorship" : "Make sponsored"}><p className="mb-2 text-sm text-ink-muted">Shows a Sponsored label. It never changes verification or ratings.</p><ActionForm action={setSponsored} submitLabel="Save" secondary className="space-y-3"><Id v={d.pro.id} /><label className="block text-sm font-bold">Last day<input type="date" name="until" required min={lagosDay(new Date())} className={inp} /></label></ActionForm>{sponsored && <ActionForm action={setSponsored} submitLabel="Stop now" secondary className="mt-3 space-y-2"><Id v={d.pro.id} /><Hide name="stop" v="1" /></ActionForm>}</More>}</Card>
        : <Card id="act" title="Activity"><Facts rows={[["Bookings", d.bookings[0]?.total_count ?? 0], ["Problems reported", d.cases.length]]} /></Card>}</div>
    {d.bookings.length > 0 && <section aria-labelledby="bk"><h2 id="bk" className="mb-3 text-xl font-extrabold">Bookings</h2><BookingRows rows={d.bookings} /></section>}
    {d.cases.length > 0 && <section aria-labelledby="cs"><h2 id="cs" className="mb-3 text-xl font-extrabold">Problems</h2><CaseRows rows={d.cases} /></section>}
    {d.logs.length > 0 && <Card id="hi" title="Account history"><ul className="divide-y divide-line">{d.logs.map((l) => <li key={l.id} className="py-2"><b>{l.action === "suspend" ? "Suspended" : "Reinstated"}</b> by {d.actors.get(l.actor_id ?? "") ?? "the system"} on {when(l.created_at)}<span className="block text-sm text-ink-muted">{describeLog(l).changes.join(", ")}</span></li>)}</ul></Card>}
    {can && <Card id="st" title={active ? "Suspend this account" : "Reinstate this account"}><p className="mb-3 text-sm text-ink-muted">{active ? `They will not be able to sign in${d.pro ? ", and their profile disappears from search" : ""}. Nothing is deleted. Open bookings stay open, so check those too.` : "They can sign in again."}</p><ActionForm action={setAccountStatus} submitLabel={active ? "Suspend account" : "Reinstate account"} secondary={active} className="max-w-xl space-y-3"><Id v={p.id} /><Hide name="active" v={active ? "no" : "yes"} /><label className="block text-sm font-bold">Reason (kept in the activity log)<input name="reason" required minLength={5} maxLength={500} className={inp} /></label></ActionForm></Card>}</div>;
}
