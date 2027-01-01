import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { PaymentSummary } from "@/lib/payments";

// Reads use the signed-in person's own access, so row level security decides what comes back.
export async function getPaymentSummary(bookingId: string): Promise<PaymentSummary | null> {
  const { data, error } = await (await createClient()).rpc("booking_payment_summary", { p_booking: bookingId });
  if (error) console.error("payment summary", error.code, error.message);
  return (data ?? null) as PaymentSummary | null;
}
export async function listMyPayments(userId: string) {
  const { data, error } = await (await createClient()).from("payment_transactions").select("id,provider_reference,amount_minor,currency,status,is_sandbox,paid_at,bookings(title)").eq("customer_id", userId).in("status", ["succeeded", "partially_refunded", "refunded"]).order("paid_at", { ascending: false }).limit(100);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as { id: string; provider_reference: string; amount_minor: number; currency: string; status: string; is_sandbox: boolean; paid_at: string; bookings: { title: string } | null }[];
}
export async function getReceipt(userId: string, id: string) {
  const { data } = await (await createClient()).from("payment_transactions").select("id,booking_id,provider_reference,amount_minor,service_fee_minor,currency,status,is_sandbox,paid_at,channel,refunds(amount_minor,status)").eq("id", id).eq("customer_id", userId).in("status", ["succeeded", "partially_refunded", "refunded"]).maybeSingle();
  return data as unknown as { id: string; booking_id: string; provider_reference: string; amount_minor: number; service_fee_minor: number; currency: string; status: string; is_sandbox: boolean; paid_at: string; channel: string | null; refunds: { amount_minor: number; status: string }[] } | null;
}
export type StatementRow = { paid_on: string; reference: string; job: string; booking_reference: string; amount_minor: number; refunded_minor: number; commission_minor: number; share_minor: number; settled: boolean; is_sandbox: boolean };
export async function getStatement(from: string | null, to: string | null): Promise<StatementRow[]> {
  const { data, error } = await (await createClient()).rpc("professional_statement", { p_from: from, p_to: to });
  if (error) throw new Error(error.message); return (data ?? []) as StatementRow[];
}
export async function getPayoutAccount(professionalId: string) {
  const { data } = await (await createClient()).from("payout_accounts").select("bank_name,account_name,account_last4").eq("professional_id", professionalId).maybeSingle();
  return data as { bank_name: string; account_name: string; account_last4: string } | null;
}

// ---------- administrators ----------
export const ADMIN_VIEWS = [{ key: "all", label: "All" }, { key: "paid", label: "Paid" }, { key: "open", label: "Not finished" }, { key: "problem", label: "Problems" }] as const;
export type AdminTx = { id: string; provider_reference: string; amount_minor: number; currency: string; status: string; is_sandbox: boolean; problem: string | null; created_at: string; bookings: { title: string; reference: string } | null; professional_profiles: { display_name: string } | null };
export type AdminRefund = { id: string; amount_minor: number; status: string; reason: string; problem: string | null; note: string | null; created_at: string; provider_reference: string | null; bookings: { title: string; reference: string; status: string } | null; payment_transactions: { amount_minor: number; currency: string; is_sandbox: boolean } | null };
export async function adminPayments(view: string, adminId: string) {
  const supabase = await createClient();
  let tx = supabase.from("payment_transactions").select("id,provider_reference,amount_minor,currency,status,is_sandbox,problem,created_at,bookings(title,reference),professional_profiles(display_name)").order("created_at", { ascending: false }).limit(50);
  if (view === "paid") tx = tx.in("status", ["succeeded", "partially_refunded", "refunded"]); if (view === "open") tx = tx.in("status", ["initiated", "pending", "abandoned", "failed"]); if (view === "problem") tx = tx.not("problem", "is", null);
  const [t, r, done, owed, settings, cats, alerts] = await Promise.all([
    tx, supabase.from("refunds").select("id,amount_minor,status,reason,problem,note,created_at,provider_reference,bookings(title,reference,status),payment_transactions(amount_minor,currency,is_sandbox)").in("status", ["requested", "approved", "processing"]).order("created_at").limit(100),
    supabase.from("refunds").select("id,amount_minor,status,reason,problem,note,created_at,provider_reference,bookings(title,reference,status),payment_transactions(amount_minor,currency,is_sandbox)").in("status", ["completed", "rejected"]).order("created_at", { ascending: false }).limit(10),
    supabase.rpc("admin_payables"), supabase.from("platform_settings").select("key,value").in("key", ["commission", "customer_fee"]), supabase.from("service_categories").select("slug,name").order("name"),
    supabase.from("notifications").select("id,title,body,created_at").eq("user_id", adminId).in("type", ["payment", "refund"]).is("read_at", null).order("created_at", { ascending: false }).limit(10),
  ]);
  const error = t.error ?? r.error ?? owed.error; if (error) throw new Error(error.message);
  const s = Object.fromEntries(((settings.data ?? []) as { key: string; value: Record<string, unknown> }[]).map((x) => [x.key, x.value]));
  return {
    transactions: (t.data ?? []) as unknown as AdminTx[], refunds: (r.data ?? []) as unknown as AdminRefund[], closedRefunds: (done.data ?? []) as unknown as AdminRefund[],
    payables: (owed.data ?? []) as { professional_id: string; display_name: string; owed_minor: number; has_account: boolean }[],
    rates: { commission: (s.commission?.default_bps ?? null) as number | null, byCategory: (s.commission?.by_category ?? {}) as Record<string, number>, fee: (s.customer_fee?.default_bps ?? null) as number | null },
    categories: (cats.data ?? []) as { slug: string; name: string }[], alerts: (alerts.data ?? []) as { id: string; title: string; body: string | null; created_at: string }[],
  };
}
