"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { ITEM_KINDS, lineMinor, quoteTotalMinor, readItems, type DraftItem } from "@/lib/quotation";
import { saveQuotation } from "@/server/jobs/actions";

const inp = "h-12 w-full rounded-xl border-2 border-line bg-surface px-3 text-base"; const lab = "mb-1 block text-sm font-bold";
export type QuoteStart = { items: DraftItem[]; scope: string; terms: string; startDate: string; finishDate: string };
export function QuoteBuilder({ bookingId, conversationId, title: t0, start, today }: { bookingId: string | null; conversationId: string; title: string; start: QuoteStart; today: string }) {
  const router = useRouter(); const [busy, go] = useTransition(); const [err, setErr] = useState<string | null>(null); const [saved, setSaved] = useState(false);
  const [rows, setRows] = useState(() => start.items.map((i, n) => ({ ...i, key: n }))); const [next, setNext] = useState(start.items.length);
  const [f, setF] = useState({ title: t0, scope: start.scope, terms: start.terms, startDate: start.startDate, finishDate: start.finishDate, validDays: "7" });
  const edit = (key: number, o: Partial<DraftItem>) => { setSaved(false); setRows((r) => r.map((x) => (x.key === key ? { ...x, ...o } : x))); };
  const field = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => { setSaved(false); setF((x) => ({ ...x, [k]: e.target.value })); } });
  const add = (kind: DraftItem["kind"]) => { setRows((r) => [...r, { kind, description: "", quantity: "1", price: "", key: next }]); setNext(next + 1); };
  const total = quoteTotalMinor(rows);
  function save(send: boolean) {
    setErr(null); setSaved(false); const check = readItems(rows); if ("error" in check) return setErr(check.error);
    if (send && !window.confirm(`Send this quotation for ${formatMoney(total)}?`)) return;
    go(async () => {
      const r = await saveQuotation({ bookingId, conversationId, title: f.title, send, items: rows.map(({ kind, description, quantity, price }) => ({ kind, description, quantity, price })), scope: f.scope, terms: f.terms, validDays: Number(f.validDays), startDate: f.startDate, finishDate: f.finishDate });
      if ("error" in r) return setErr(r.error);
      if (send) router.push(`/workspace/messages/${r.conversationId}`); else { setSaved(true); if (!bookingId) router.replace(`/workspace/quotations/new?booking=${r.bookingId}`); router.refresh(); }
    });
  }
  return (
    <div className="space-y-6">
      {!bookingId && <div><label htmlFor="q-title" className={lab}>Job title</label><input id="q-title" maxLength={120} className={inp} placeholder="e.g. Fix leaking kitchen tap" {...field("title")} /></div>}
      <section aria-labelledby="items" className="rounded-card bg-surface p-4 shadow-soft sm:p-5"><h2 id="items" className="text-xl font-extrabold">What it costs</h2>
        <ul className="mt-2 divide-y divide-line">{rows.map((r, n) => (
          <li key={r.key} className="grid grid-cols-[1fr_4.5rem_1fr] gap-2 py-4 md:grid-cols-[9rem_1fr_5rem_9rem_7rem_2.75rem] md:items-end">
            <label className="col-span-3 text-sm font-bold md:col-span-1">Type<select value={r.kind} onChange={(e) => edit(r.key, { kind: e.target.value as DraftItem["kind"] })} className={`${inp} mt-1 font-normal`}>{ITEM_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></label>
            <label className="col-span-3 text-sm font-bold md:col-span-1">Description<input value={r.description} maxLength={200} onChange={(e) => edit(r.key, { description: e.target.value })} className={`${inp} mt-1 font-normal`} placeholder={r.kind === "material" ? "e.g. Tap washer" : r.kind === "discount" ? "e.g. Returning customer" : "e.g. Replace tap"} /></label>
            <label className="text-sm font-bold">Qty<input value={r.quantity} inputMode="decimal" onChange={(e) => edit(r.key, { quantity: e.target.value })} className={`${inp} mt-1 font-normal`} /></label>
            <label className="col-span-2 text-sm font-bold md:col-span-1">Price each (₦)<input value={r.price} inputMode="decimal" onChange={(e) => edit(r.key, { price: e.target.value })} className={`${inp} mt-1 font-normal`} placeholder="8,500" /></label>
            <p className="col-span-2 self-center text-right font-extrabold text-forest md:col-span-1 md:self-end md:pb-3">{r.kind === "discount" && lineMinor(r) > 0 ? "-" : ""}{formatMoney(lineMinor(r))}</p>
            <button type="button" aria-label={`Remove item ${n + 1}`} disabled={rows.length === 1} onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))} className="grid h-11 w-11 place-items-center justify-self-end rounded-full text-danger hover:bg-danger/10 disabled:opacity-30"><Trash2 className="h-5 w-5" aria-hidden="true" /></button>
          </li>))}</ul>
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">{ITEM_KINDS.map((k) => <button key={k.key} type="button" onClick={() => add(k.key)} disabled={rows.length >= 30} className="inline-flex h-11 items-center gap-1.5 rounded-control bg-mint-100 px-4 text-sm font-bold text-forest hover:bg-mint"><Plus className="h-4 w-4" aria-hidden="true" />{k.label}</button>)}</div>
        <p className="mt-5 flex items-baseline justify-between border-t-2 border-line pt-4 text-lg font-extrabold"><span>Total</span><span className="text-3xl text-forest" aria-live="polite">{formatMoney(Math.max(0, total))}</span></p></section>
      <section aria-labelledby="det" className="space-y-4 rounded-card bg-surface p-4 shadow-soft sm:p-5"><h2 id="det" className="text-xl font-extrabold">Details</h2>
        <div><label htmlFor="q-scope" className={lab}>What is included (optional)</label><textarea id="q-scope" rows={3} maxLength={3000} className={`${inp} h-auto py-2`} {...field("scope")} /></div>
        <div className="grid gap-4 sm:grid-cols-3"><div><label htmlFor="q-start" className={lab}>Can start on</label><input id="q-start" type="date" min={today} className={inp} {...field("startDate")} /></div><div><label htmlFor="q-end" className={lab}>Should finish by</label><input id="q-end" type="date" min={f.startDate || today} className={inp} {...field("finishDate")} /></div>
          <div><label htmlFor="q-valid" className={lab}>Price is valid for</label><select id="q-valid" className={inp} {...field("validDays")}>{[3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} days</option>)}</select></div></div>
        <div><label htmlFor="q-terms" className={lab}>Terms (optional)</label><textarea id="q-terms" rows={2} maxLength={2000} className={`${inp} h-auto py-2`} placeholder="e.g. Guarantee of 30 days on the repair" {...field("terms")} /></div></section>
      {err && <p role="alert" className="font-semibold text-danger">{err}</p>}{saved && <p role="status" className="font-semibold text-success">Draft saved. The customer cannot see it until you send it.</p>}
      <div className="flex flex-wrap gap-3"><Button type="button" disabled={busy} onClick={() => save(true)}>{busy ? "Please wait…" : "Send quotation"}</Button><Button type="button" variant="secondary" disabled={busy} onClick={() => save(false)}>Save as draft</Button></div>
    </div>
  );
}
