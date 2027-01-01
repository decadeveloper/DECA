import Link from "next/link";
import { btn, card, inp, Title } from "@/components/admin/parts";
import { when } from "@/components/customer/booking-parts";
import { Notice } from "@/components/marketplace/notice";
import { describeLog, LOG_TYPES } from "@/lib/admin";
import { getLog } from "@/server/admin/console";
import { requireRole } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Activity log" };
export default async function Page({ searchParams }: { searchParams: Promise<{ type?: string; before?: string }> }) {
  await requireRole(["admin", "super_admin"]); const sp = await searchParams; const type = LOG_TYPES.find(([k]) => k === sp.type)?.[0] ?? null; const before = /^\d{1,15}$/.test(sp.before ?? "") ? Number(sp.before) : null; const d = await getLog(type, before).catch(() => null);
  return <div className="space-y-5"><Title sub="What administrators did and when. Nobody can edit or delete this.">Activity log</Title><form className="flex items-end gap-3"><label className="min-w-0 flex-1 text-sm font-bold sm:max-w-xs">Show<select name="type" defaultValue={type ?? ""} className={inp}><option value="">Everything</option>{LOG_TYPES.map(([k, v]) => <option key={k} value={k}>{v.charAt(0).toUpperCase() + v.slice(1)}</option>)}</select></label><button className={btn}>Filter</button></form>
    {!d ? <Notice title="We could not load the log">Please try again in a moment.</Notice> : d.rows.length === 0 ? <Notice title="Nothing here yet" /> : <><ul className={`${card} divide-y divide-line py-0`}>{d.rows.map((r) => { const x = describeLog(r); if (r.action === "update" && x.changes.length === 0) return null; const who = r.entity_type === "profiles" && !x.title.includes(":") ? d.actors.get(r.entity_id ?? "") : null; return <li key={r.id} className="py-3"><p className="break-words font-bold">{x.title}{who ? `: ${who}` : ""}</p><p className="text-sm text-ink-muted">{r.actor_id ? d.actors.get(r.actor_id) ?? "Someone" : "Automatic"} · {when(r.created_at, true)}</p>{x.changes.length > 0 && <ul className="mt-1 text-sm">{x.changes.slice(0, 8).map((c) => <li key={c} className="break-words">{c}</li>)}</ul>}</li>; })}</ul>{d.more && <Link href={`/admin/log?${new URLSearchParams({ ...(type && { type }), before: String(d.rows.at(-1)!.id) })}`} className={btn}>Older</Link>}</>}</div>;
}
