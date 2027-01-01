"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { publicEnv } from "@/lib/env";
import { nairaToKobo } from "@/lib/naira";
import { percentToBps } from "@/lib/payments";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/server/auth/actions";
import { requireRole } from "@/server/auth/session";
import { dbMessage } from "@/server/onboarding/common";
import { getPaymentSummary } from "./queries";
import { checkPayment, checkRefund, paymentsReady, savePayoutAccount, sendRefund, startPayment } from "./service";
import { ProviderRefused } from "./types";

const uuid = z.string().uuid(); const say = (m: string) => m.charAt(0).toUpperCase() + m.slice(1); const OFF = "Online payment is not available right now. Please try again later.";
const refresh = () => { revalidatePath("/account", "layout"); revalidatePath("/workspace", "layout"); revalidatePath("/admin", "layout"); };
const dbError = (e: unknown, fallback: string) => (e && typeof e === "object" && "code" in e ? say(dbMessage(e as { code?: string; message: string }, fallback)) : fallback);

// ---------- customer ----------
export async function payBooking(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireRole(["customer"]); const id = uuid.safeParse(form.get("id")); if (!id.success) return { error: "Booking not found." };
  const p = paymentsReady(); if (!p.ready) { console.error("payments unavailable:", p.reason); return { error: OFF }; }
  if (!user.email) return { error: "Add an email address to your account first. Paystack sends the receipt there." };
  const s = await getPaymentSummary(id.data); if (!s) return { error: "Booking not found." }; if (!s.can_pay) return { error: "There is nothing to pay on this booking." };
  const site = publicEnv().NEXT_PUBLIC_SITE_URL.replace(/\/$/, ""); let to: string;
  try {
    const r = await startPayment(p.provider, { bookingId: id.data, customerId: user.id, email: user.email, callbackUrl: `${site}/account/payments/return`, cancelUrl: `${site}/account/bookings/${id.data}`, openReference: s.open_reference });
    to = "url" in r ? r.url : `/account/bookings/${id.data}?payment=done`;
  } catch (e) { console.error("start payment", e instanceof Error ? e.message : e); return { error: dbError(e, "We could not open Paystack. You have not been charged. Please try again.") }; }
  refresh(); redirect(to);
}
export async function checkMyPayment(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["customer"]); const id = uuid.safeParse(form.get("id")); const p = paymentsReady(); if (!id.success || !p.ready) return { error: OFF };
  const s = await getPaymentSummary(id.data); if (!s?.open_reference) { refresh(); return { notice: "There is no payment waiting." }; }
  try { const r = await checkPayment(p.provider, s.open_reference); refresh(); return r === "succeeded" ? { notice: "Payment received." } : r === "pending" ? { notice: "Paystack is still waiting for this payment." } : { notice: "That payment did not go through. You can pay again." }; }
  catch { return { error: "We could not reach Paystack. Please try again in a moment." }; }
}
export async function askRefund(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["customer"]);
  const p = z.object({ id: uuid, reason: z.string().trim().min(5, "Say why you are asking for a refund").max(500), amount: z.string().max(20).optional() }).safeParse(Object.fromEntries(form)); if (!p.success) return { error: p.error.issues[0]?.message };
  const typed = (p.data.amount ?? "").trim(); const kobo = typed ? nairaToKobo(typed) : null; if (typed && kobo === null) return { error: "Enter the amount in naira, for example 5,000." };
  const { error } = await (await createClient()).rpc("request_refund", { p_booking: p.data.id, p_reason: p.data.reason, p_amount_minor: kobo });
  if (error) return { error: say(dbMessage(error, "We could not send that. Please try again.")) };
  refresh(); return { notice: "Sent. DECA will review it and tell you the decision.", ok: true };
}

// ---------- professional ----------
export async function saveBank(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireRole(["professional"]); const p = paymentsReady(); if (!p.ready) return { error: "Bank details cannot be checked right now. Please try again later." };
  const f = z.object({ bank: z.string().min(2, "Choose your bank").max(20), number: z.string().trim().regex(/^\d{10}$/, "The account number has 10 digits"), name: z.string().trim().min(3, "Enter the account name").max(100) }).safeParse(Object.fromEntries(form)); if (!f.success) return { error: f.error.issues[0]?.message };
  try {
    const bank = (await p.provider.listBanks()).find((b) => b.code === f.data.bank); if (!bank) return { error: "Choose your bank from the list." };
    const name = await savePayoutAccount(p.provider, { userId: user.id, name: f.data.name, accountNumber: f.data.number, bank }); refresh(); return { notice: `Saved: ${name}.`, ok: true };
  } catch (e) { return { error: e instanceof ProviderRefused ? "Paystack could not find that account. Check the bank and the number." : dbError(e, "We could not save that. Please try again.") }; }
}

// ---------- administrators ----------
const admin = () => requireRole(["admin", "super_admin"]);
const sent: Record<string, string> = { completed: "Refund sent.", processing: "Sent to Paystack. It is on its way.", "needs-attention": "Paystack needs the customer's bank details. Open Refunds in your Paystack dashboard to add them.", failed: "Paystack could not make this refund. You can send it again." };
async function send(id: string): Promise<FormState> {
  const p = paymentsReady(); if (!p.ready) return { error: p.reason };
  try { const r = await sendRefund(p.provider, id); refresh(); return "error" in r ? { error: r.error } : { notice: sent[r.state] ?? "Sent to Paystack." }; }
  catch (e) { refresh(); return { error: dbError(e, "We could not send the refund. Press Check before trying again.") }; }
}
export async function decideRefund(_: FormState, form: FormData): Promise<FormState> {
  await admin(); const id = uuid.safeParse(form.get("id")); if (!id.success) return { error: "Refund not found." }; const yes = form.get("answer") === "yes";
  const { error } = await (await createClient()).rpc("decide_refund", { p_refund: id.data, p_approve: yes, p_note: String(form.get("note") ?? "").slice(0, 500) || null });
  if (error) return { error: say(dbMessage(error)) };
  if (yes) return send(id.data);
  refresh(); return { notice: "Refund turned down. The customer has been told why." };
}
export async function resendRefund(_: FormState, form: FormData): Promise<FormState> { await admin(); const id = uuid.safeParse(form.get("id")); return id.success ? send(id.data) : { error: "Refund not found." }; }
export async function recheckRefund(_: FormState, form: FormData): Promise<FormState> {
  await admin(); const p = paymentsReady(); if (!p.ready) return { error: p.reason }; const id = uuid.safeParse(form.get("id")); if (!id.success) return { error: "Refund not found." };
  const { data } = await (await createClient()).from("refunds").select("provider_reference").eq("id", id.data).maybeSingle(); const ref = (data as { provider_reference: string | null } | null)?.provider_reference; if (!ref) return { error: "This refund has not been sent yet." };
  try { const r = await checkRefund(p.provider, ref); refresh(); return { notice: r === "approved" ? "Paystack did not receive it. Send it again." : sent[r] ?? "Checked." }; } catch { return { error: "We could not reach Paystack. Please try again in a moment." }; }
}
/** Asks Paystack about recent payments that never finished, in case a message from Paystack was missed. */
export async function checkOpenPayments(): Promise<FormState> {
  await admin(); const p = paymentsReady(); if (!p.ready) return { error: p.reason };
  const { data } = await (await createClient()).from("payment_transactions").select("provider_reference").in("status", ["initiated", "pending", "abandoned"]).gt("created_at", new Date(Date.now() - 3 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(20);
  let found = 0, failed = 0; const rows = (data ?? []) as { provider_reference: string }[];
  for (const r of rows) try { if ((await checkPayment(p.provider, r.provider_reference)) === "succeeded") found++; } catch { failed++; }
  refresh(); return failed ? { error: `Paystack did not answer for ${failed} of ${rows.length}. Try again in a moment.` } : { notice: `Checked ${rows.length}. ${found} had been paid and ${found === 1 ? "is" : "are"} now recorded.` };
}
export async function clearAlerts(): Promise<FormState> {
  const user = await admin(); await (await createClient()).from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).in("type", ["payment", "refund"]).is("read_at", null); refresh(); return { notice: "Cleared." };
}
export async function saveRates(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["super_admin"]); const commission = percentToBps(String(form.get("commission") ?? "")), fee = percentToBps(String(form.get("fee") ?? "")); const by: Record<string, number> = {};
  for (const [k, v] of form.entries()) if (k.startsWith("cat:")) { const b = percentToBps(String(v)); if (b === undefined) return { error: "Enter percentages like 10 or 12.5." }; if (b !== null) by[k.slice(4)] = b; }
  if (commission === undefined || fee === undefined) return { error: "Enter percentages like 10 or 12.5." };
  const { error } = await (await createClient()).rpc("set_payment_rates", { p_commission_bps: commission, p_by_category: by, p_fee_bps: fee });
  if (error) return { error: say(dbMessage(error)) }; refresh(); return { notice: "Saved. New payments use these rates. Earlier payments keep theirs.", ok: true };
}
