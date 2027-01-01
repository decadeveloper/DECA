import Link from "next/link";
import { btn, Card, Facts, Hide, Id, inp, Title } from "@/components/admin/parts";
import { Notice } from "@/components/marketplace/notice";
import { ActionForm } from "@/components/onboarding/action-form";
import { Badge } from "@/components/ui/badge";
import { getSettings } from "@/server/admin/console";
import { saveStates, setTeam } from "@/server/admin/console-actions";
import { requireRole } from "@/server/auth/session";
import { paymentsReady } from "@/server/payments/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };
export default async function Page() {
  const me = await requireRole(["admin", "super_admin"]); const d = await getSettings().catch(() => null); if (!d) return <Notice title="We could not load settings">Please try again in a moment.</Notice>; const boss = me.role === "super_admin", p = paymentsReady();
  return <div className="space-y-6"><Title>Settings</Title>
    <Card id="tm" title="DECA team"><ul className="divide-y divide-line">{d.team.map((t) => <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0"><b className="block">{t.full_name || t.email}</b><span className="block break-all text-sm text-ink-muted">{t.email}</span></span><span className="flex items-center gap-3"><Badge tone={t.status === "active" ? "neutral" : "danger"}>{t.status !== "active" ? "Suspended" : t.role === "super_admin" ? "Super admin" : "Admin"}</Badge>{boss && t.role === "admin" && <ActionForm action={setTeam} submitLabel="Remove" secondary className="space-y-1"><Id v={t.id} /><Hide name="add" v="no" /></ActionForm>}</span></li>)}</ul>
      {boss ? <ActionForm action={setTeam} submitLabel="Make administrator" className="mt-4 max-w-xl space-y-3 border-t border-line pt-4"><Hide name="add" v="yes" /><label className="block text-sm font-bold">Add someone by email<input name="email" type="email" required className={inp} /></label><p className="text-sm text-ink-muted">They must first register as a customer, with an account that has no bookings. Administrators can read documents, reported chats and account details, so add only people you trust.</p></ActionForm> : <p className="mt-3 text-sm text-ink-muted">Only a super admin can change the team.</p>}</Card>
    <Card id="ts" title="Your two-step sign-in"><p className="mb-3 text-sm text-ink-muted">Add a second phone as a spare, so that losing one does not lock you out.</p><Link href="/two-step?add=1" className={btn}>Add a second phone</Link></Card>
    <Card id="st" title="States you serve"><p className="mb-3 text-sm text-ink-muted">Untick a state to take it out of location lists. People already there keep their accounts.</p><ActionForm action={saveStates} submitLabel="Save states" className="space-y-4"><div className="grid grid-cols-2 gap-x-4 sm:grid-cols-3 lg:grid-cols-4">{d.states.map((s) => <label key={s.id} className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" name="state" value={s.id} defaultChecked={s.is_active} className="h-5 w-5 shrink-0 accent-[var(--c-forest)]" />{s.name}</label>)}</div></ActionForm></Card>
    <Card id="py" title="Payments"><Facts rows={[["Paystack", p.ready ? (p.sandbox ? "Connected, test money only" : "Connected, live") : `Off: ${p.reason}`], ["Payouts to professionals", "Not built yet"]]} /><Link href="/admin/payments" className={`${btn} mt-3`}>Commission and fees</Link></Card></div>;
}
