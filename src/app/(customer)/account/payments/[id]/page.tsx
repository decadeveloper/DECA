import Link from "next/link";
import { notFound } from "next/navigation";
import { Logo } from "@/components/logo";
import { PrintButton } from "@/components/payments/print-button";
import { formatMoney } from "@/lib/money";
import { getBookingDetail, requireCustomer } from "@/server/customer/queries";
import { getReceipt } from "@/server/payments/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Receipt" };
const CHANNEL: Record<string, string> = { card: "Card", bank: "Bank", ussd: "USSD", bank_transfer: "Bank transfer", qr: "QR code", mobile_money: "Mobile money" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireCustomer(); const { id } = await params; if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const r = await getReceipt(user.id, id); if (!r) notFound(); const d = await getBookingDetail(r.booking_id).catch(() => null);
  const back = r.refunds.filter((x) => x.status === "completed").reduce((n, x) => n + x.amount_minor, 0); const money = (n: number) => formatMoney(n, r.currency);
  const lines: [string, string][] = [["Receipt number", r.provider_reference], ["Date", new Date(r.paid_at).toLocaleString("en-NG", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Lagos" })], ["Paid by", user.fullName || user.email || ""], ["Professional", d?.professional.name ?? ""], ["Job", d?.booking.title ?? ""], ["Booking", d?.booking.reference ?? ""], ["Paid with", r.channel ? CHANNEL[r.channel] ?? r.channel.replace(/_/g, " ") : "Paystack"]];
  return (
    <div className="space-y-4"><Link href={`/account/bookings/${r.booking_id}`} className="inline-flex h-11 items-center text-sm font-bold text-forest print:hidden">Back to booking</Link>
      <article className="mx-auto max-w-xl rounded-card bg-surface p-6 shadow-soft sm:p-8"><div className="flex items-center justify-between gap-4"><Logo className="h-7" /><h1 className="text-xl font-extrabold">Receipt</h1></div>
        {r.is_sandbox && <p className="mt-5 rounded-2xl bg-warning/10 p-3 text-center text-sm font-bold">TEST RECEIPT. No real money was paid.</p>}
        <dl className="mt-5 divide-y divide-line text-sm">{lines.filter((l) => l[1]).map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-2"><dt className="shrink-0 text-ink-muted">{k}</dt><dd className="min-w-0 break-words text-right font-semibold">{v}</dd></div>)}</dl>
        <dl className="mt-4 border-t-2 border-ink pt-3">{r.service_fee_minor > 0 && <><div className="flex justify-between py-1"><dt>Work</dt><dd>{money(r.amount_minor - r.service_fee_minor)}</dd></div><div className="flex justify-between py-1"><dt>DECA service fee</dt><dd>{money(r.service_fee_minor)}</dd></div></>}<div className="flex justify-between py-1 text-lg font-extrabold"><dt>Total paid</dt><dd>{money(r.amount_minor)}</dd></div>{back > 0 && <div className="flex justify-between py-1 font-bold"><dt>Refunded</dt><dd>{money(back)}</dd></div>}</dl>
      </article><div className="text-center"><PrintButton /></div></div>
  );
}
