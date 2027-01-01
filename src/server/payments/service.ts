import "server-only";
import { createServiceClient } from "@/lib/supabase/service";
import { getPaymentProvider } from "./registry";
import { ProviderRefused, type PaymentProvider, type RefundResult } from "./types";
import type { PaymentNews } from "./webhook";

// The one place that uses the service key for payments. Callers must already have checked who is signed in.
export type PaymentOutcome = "succeeded" | "pending" | "failed" | "abandoned" | "mismatch" | "unknown";
async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await createServiceClient().rpc(fn, args); if (error) throw error; return data as T;
}

/** Asks the provider what happened and records the answer. Safe to call any number of times. */
export async function checkPayment(provider: PaymentProvider, reference: string): Promise<PaymentOutcome> {
  let v; try { v = await provider.verify(reference); }
  catch (e) { if (e instanceof ProviderRefused) return "unknown"; throw e; }      // the provider does not know this reference
  if (v.reference !== reference) return "mismatch";
  if (v.status === "reversed") { await rpc("alert_admins", { p_title: "Payment reversed at Paystack", p_body: reference }); return "pending"; }
  const ok = v.status === "success";
  return rpc<PaymentOutcome>("confirm_payment", { p_reference: reference, p_status: v.status, p_amount: ok ? v.amountMinor : null, p_currency: ok ? v.currency : null, p_sandbox: v.sandbox ?? provider.isSandbox, p_paid_at: v.paidAt, p_fee: v.feeMinor ?? 0, p_channel: v.channel ?? null });
}

/** Starts a payment, or returns the one already open. The amount always comes from the database. */
export async function startPayment(provider: PaymentProvider, i: { bookingId: string; customerId: string; email: string; callbackUrl: string; cancelUrl: string; openReference: string | null }): Promise<{ url: string } | { paid: true }> {
  if (i.openReference && (await checkPayment(provider, i.openReference)) === "succeeded") return { paid: true };      // it went through earlier but the customer never came back
  const t = await rpc<{ id: string; reference: string; amount_minor: number; currency: string; url: string | null }>("begin_payment", { p_booking: i.bookingId, p_customer: i.customerId, p_provider: provider.id, p_sandbox: provider.isSandbox });
  if (t.url) return { url: t.url };
  try {
    const r = await provider.initialize({ reference: t.reference, amountMinor: t.amount_minor, currency: t.currency, email: i.email, callbackUrl: i.callbackUrl, metadata: { booking_id: i.bookingId, cancel_action: i.cancelUrl } });
    if (!provider.isCheckoutUrl(r.authorizationUrl)) throw new ProviderRefused("unexpected checkout address");
    await rpc("attach_checkout", { p_transaction: t.id, p_url: r.authorizationUrl }); return { url: r.authorizationUrl };
  } catch (e) { await rpc("fail_payment_start", { p_transaction: t.id }); throw e; }
}

const applyRefund = (r: RefundResult) => rpc<string>("finish_refund", { p_reference: r.reference, p_state: r.state, p_amount: r.state === "processed" ? r.amountMinor : null });
export async function sendRefund(provider: PaymentProvider, refundId: string): Promise<{ state: string } | { error: string }> {
  const c = await rpc<{ reference: string; transaction_reference: string; amount_minor: number; sandbox: boolean } | null>("claim_refund", { p_refund: refundId });
  if (!c) return { error: "This refund is already being sent." };
  if (c.sandbox !== provider.isSandbox) { await rpc("release_refund", { p_reference: c.reference, p_problem: "This payment was made with a different Paystack key (test or live)." }); return { error: "This payment was made with a different Paystack key (test or live)." }; }
  try { return { state: await applyRefund(await provider.refund({ transactionReference: c.transaction_reference, reference: c.reference, amountMinor: c.amount_minor, reason: "DECA refund" })) }; }
  catch (e) {
    if (e instanceof ProviderRefused) { await rpc("release_refund", { p_reference: c.reference, p_problem: e.message }); return { error: e.message }; }
    return { state: "processing" };     // no clear answer: it stays "processing" so it cannot be sent twice, and can be checked
  }
}
/** Looks up a refund that is still processing. If the provider never received it, it goes back to be sent again. */
export async function checkRefund(provider: PaymentProvider, reference: string): Promise<string> {
  const r = await provider.getRefund(reference); if (r) return applyRefund(r);
  await rpc("release_refund", { p_reference: reference, p_problem: "Paystack did not receive this refund. Send it again." }); return "approved";
}

export async function processNews(provider: PaymentProvider, n: PaymentNews): Promise<void> {
  if (n.eventType === "charge.success" && n.reference) { await checkPayment(provider, n.reference); return; }
  if (n.eventType.startsWith("refund.")) {
    if (n.refundReference?.startsWith("deca-rf-")) { const r = await provider.getRefund(n.refundReference); if (!r) throw new Error("refund not found yet"); await applyRefund(r); }
    else await rpc("alert_admins", { p_title: "Refund made outside DECA", p_body: `${n.eventType} ${n.reference ?? ""}. It was started in the Paystack dashboard, so DECA's records do not include it.` });
    return;
  }
  if (n.eventType.startsWith("charge.dispute.")) await rpc("alert_admins", { p_title: "Bank dispute on a payment", p_body: `${n.eventType} ${n.reference ?? ""}. Answer it in your Paystack dashboard before the deadline.` });
}
export const webhookStore = {
  open: (e: { provider: string; eventId: string; eventType: string; payload: Record<string, unknown> }) => rpc<"new" | "retry" | "done">("open_payment_event", { p_provider: e.provider, p_event_id: e.eventId, p_event_type: e.eventType, p_payload: e.payload }),
  close: async (e: { provider: string; eventId: string; reference: string | null }) => { await rpc("close_payment_event", { p_provider: e.provider, p_event_id: e.eventId, p_reference: e.reference }); },
};
export async function savePayoutAccount(provider: PaymentProvider, i: { userId: string; name: string; accountNumber: string; bank: { name: string; code: string } }): Promise<string> {
  const r = await provider.createRecipient({ name: i.name, accountNumber: i.accountNumber, bankCode: i.bank.code });
  await rpc("save_payout_account", { p_user: i.userId, p_bank_name: r.bankName || i.bank.name, p_bank_code: i.bank.code, p_account_name: r.accountName, p_last4: i.accountNumber.slice(-4), p_provider: provider.id, p_recipient: r.code });
  return r.accountName;
}
/** Ready to use, or a plain reason for administrators. */
export function paymentsReady() { const l = getPaymentProvider(); return l.available ? { ready: true as const, sandbox: l.provider.isSandbox, provider: l.provider } : { ready: false as const, reason: l.reason }; }
