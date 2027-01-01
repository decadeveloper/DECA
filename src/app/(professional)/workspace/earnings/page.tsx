import { Notice } from "@/components/marketplace/notice";
import { ActionForm } from "@/components/onboarding/action-form";
import { Badge } from "@/components/ui/badge";
import { Metric, PageHeader, when } from "@/components/workspace/ui";
import { formatMoney } from "@/lib/money";
import { isoDate } from "@/lib/payments";
import { saveBank } from "@/server/payments/actions";
import { getPayoutAccount, getStatement, type StatementRow } from "@/server/payments/queries";
import { paymentsReady } from "@/server/payments/service";
import { getEarningsLists, requireProfessional } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Earnings" };
const inp = "mt-1 h-12 w-full min-w-0 rounded-xl border-2 border-line bg-surface px-3 text-base font-normal"; const btn = "inline-flex h-12 items-center rounded-control px-5 font-bold text-forest ring-2 ring-inset ring-forest hover:bg-mint-100";
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { professionalId } = await requireProfessional(); const sp = await searchParams; const from = isoDate(sp.from), to = isoDate(sp.to); const p = paymentsReady();
  const [rows, lists, account, banks] = await Promise.all([getStatement(from, to).catch(() => null), getEarningsLists().catch(() => null), getPayoutAccount(professionalId), p.ready ? p.provider.listBanks().catch(() => []) : []]);
  if (!rows || !lists) return <Notice title="We could not load earnings">Please try again in a moment.</Notice>;
  const sum = (f: (r: StatementRow) => number) => formatMoney(rows.reduce((n, r) => n + f(r), 0)); const qs = new URLSearchParams({ ...(from && { from }), ...(to && { to }) }).toString();
  return (
    <div className="space-y-10"><PageHeader title="Earnings" sub="What customers paid through DECA, and your share once the job is complete." />
      {rows.some((r) => r.is_sandbox) && <p className="rounded-2xl bg-warning/10 p-4 font-semibold">These include test payments. No real money has moved.</p>}
      <form className="grid grid-cols-2 items-end gap-3 sm:flex"><label className="min-w-0 text-sm font-bold">From<input type="date" name="from" defaultValue={from ?? ""} className={inp} /></label><label className="min-w-0 text-sm font-bold">To<input type="date" name="to" defaultValue={to ?? ""} className={inp} /></label><button className={`${btn} justify-center`}>Show</button><a href={`/workspace/earnings/statement${qs ? `?${qs}` : ""}`} download className={`${btn} justify-center`}>Download</a></form>
      <section aria-label="Totals" className="grid grid-cols-2 gap-4 xl:grid-cols-4"><Metric label="Paid by customers" value={sum((r) => r.amount_minor)} /><Metric label="Refunded" value={sum((r) => r.refunded_minor)} /><Metric label="DECA commission" value={sum((r) => r.commission_minor)} /><Metric label="Your share" value={sum((r) => r.share_minor)} hint="From completed jobs" /></section>
      <section aria-labelledby="tx"><h2 id="tx" className="text-xl font-extrabold">Payments</h2>{rows.length === 0 ? <p className="mt-3 text-ink-muted">{from || to ? "No payments in these dates." : "No payments yet."}</p> : <ul className="mt-3 divide-y divide-line rounded-card bg-surface px-5 shadow-soft">{rows.map((r) => <li key={r.reference} className="flex flex-wrap items-center justify-between gap-3 py-4"><div className="min-w-0"><p className="truncate font-bold">{r.job}</p><p className="text-sm text-ink-muted">{when(r.paid_on)} · {r.booking_reference}</p></div><div className="text-right"><p className="font-extrabold">{formatMoney(r.amount_minor)}</p><p className="text-sm text-ink-muted">{r.settled ? `Your share ${formatMoney(r.share_minor)}` : r.refunded_minor >= r.amount_minor ? "Refunded" : "Job not completed yet"}</p>{r.is_sandbox && <Badge tone="warning">Test</Badge>}</div></li>)}</ul>}</section>
      <section aria-labelledby="bank" className="rounded-card bg-surface p-5 shadow-soft"><h2 id="bank" className="text-xl font-extrabold">Bank account for payouts</h2><p className="mt-1 text-sm text-ink-muted">Payouts have not started yet. Your share is worked out here, and sending it to your bank comes later.</p>
        {account && <p className="mt-3 rounded-2xl bg-mint-50 p-4"><b>{account.bank_name}</b> ending {account.account_last4}<span className="block text-sm">{account.account_name}</span></p>}
        {p.ready && banks.length > 0 ? <details className="mt-3" open={!account}><summary className="flex h-11 cursor-pointer items-center text-sm font-bold text-forest underline">{account ? "Change the account" : "Add your account"}</summary><ActionForm action={saveBank} submitLabel="Save account" className="mt-2 max-w-md space-y-3"><label className="block text-sm font-bold">Bank<select name="bank" required defaultValue="" className={inp}><option value="" disabled>Choose your bank</option>{banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select></label><label className="block text-sm font-bold">Account number<input name="number" required inputMode="numeric" pattern="\d{10}" maxLength={10} autoComplete="off" className={inp} /></label><label className="block text-sm font-bold">Account name<input name="name" required minLength={3} maxLength={100} className={inp} /></label><p className="text-sm text-ink-muted">DECA keeps only the last 4 digits.</p></ActionForm></details> : <p className="mt-3 text-sm font-semibold">Bank details can be added once payments are switched on.</p>}</section>
      {lists.payouts.length > 0 && <section aria-labelledby="po"><h2 id="po" className="text-xl font-extrabold">Payouts</h2><ul className="mt-3 divide-y divide-line rounded-card bg-surface px-5 shadow-soft">{lists.payouts.map((x) => <li key={x.id} className="flex items-center justify-between py-3"><span>{when(x.created_at)}</span><span className="flex items-center gap-3"><b>{formatMoney(x.amount_minor, x.currency)}</b><Badge>{x.status}</Badge></span></li>)}</ul></section>}
    </div>
  );
}
