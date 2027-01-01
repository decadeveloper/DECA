"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { nairaToKobo } from "@/lib/naira";
import { quotationSchema, readItems, type QuotationInput } from "@/lib/quotation";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/server/auth/actions";
import { requireRole } from "@/server/auth/session";
import { dbMessage } from "@/server/onboarding/common";

// Every rule (who may act, when, and with what amounts) is enforced again by the database functions these call.
const uuid = z.string().uuid();
const refresh = () => { revalidatePath("/account", "layout"); revalidatePath("/workspace", "layout"); };
const say = (m: string) => m.charAt(0).toUpperCase() + m.slice(1);
async function call(fn: string, args: Record<string, unknown>, ok: string): Promise<FormState> {
  const { error } = await (await createClient()).rpc(fn, args);
  if (error) return { error: say(dbMessage(error, "We could not save that. Please try again.")) };
  refresh(); return { notice: ok, ok: true };
}

export async function saveQuotation(input: QuotationInput): Promise<{ error: string } | { conversationId: string; bookingId: string }> {
  await requireRole(["professional"]);
  const p = quotationSchema.safeParse(input); if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the quotation and try again." };
  const d = p.data; const items = readItems(d.items); if ("error" in items) return items;
  const { data, error } = await (await createClient()).rpc("save_quotation", {
    p_booking: d.bookingId, p_conversation: d.conversationId, p_title: d.title, p_items: items.items, p_send: d.send,
    p_details: { scope_of_work: d.scope, terms: d.terms, valid_days: d.validDays, proposed_start: d.startDate ? `${d.startDate}T09:00:00+01:00` : "", estimated_completion_on: d.finishDate ?? "" },
  });
  if (error) return { error: say(dbMessage(error, "We could not save the quotation. Please try again.")) };
  refresh(); const r = data as { conversation_id: string; booking_id: string }; return { conversationId: r.conversation_id, bookingId: r.booking_id };
}
export async function withdrawQuotation(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["professional"]); const id = uuid.safeParse(form.get("quotationId")), b = uuid.safeParse(form.get("bookingId")); if (!id.success || !b.success) return { error: "Quotation not found." };
  const r = await call("withdraw_quotation", { p_quotation: id.data }, "Quotation withdrawn."); if (r.error) return r;
  redirect(`/workspace/quotations/new?booking=${b.data}`);
}
export async function scheduleJob(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["professional"]);
  const p = z.object({ id: uuid, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/) }).safeParse(Object.fromEntries(form)); if (!p.success) return { error: "Choose a date and a time." };
  return call("schedule_job", { p_booking: p.data.id, p_start: `${p.data.date}T${p.data.time}:00+01:00` }, "Saved. The customer has been told.");
}
const photos = z.string().transform((s) => { try { return JSON.parse(s) as unknown; } catch { return null; } }).pipe(z.array(z.string().max(300)).max(8));
export async function postUpdate(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["professional"]);
  const p = z.object({ id: uuid, message: z.string().trim().max(1000), photos }).safeParse(Object.fromEntries(form)); if (!p.success) return { error: "Check the update and try again." };
  return call("post_job_update", { p_booking: p.data.id, p_message: p.data.message, p_paths: p.data.photos }, "Update sent to the customer.");
}
export async function finishJob(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["professional"]);
  const p = z.object({ id: uuid, message: z.string().trim().max(1000), photos }).safeParse(Object.fromEntries(form)); if (!p.success) return { error: "Check the note and try again." };
  return call("submit_completion", { p_booking: p.data.id, p_message: p.data.message, p_paths: p.data.photos }, "Sent. The customer can now confirm the job is complete.");
}
export async function notFinished(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["customer"]);
  const p = z.object({ id: uuid, reason: z.string().trim().min(3, "Say what still needs doing").max(300) }).safeParse(Object.fromEntries(form)); if (!p.success) return { error: p.error.issues[0]?.message };
  return call("transition_booking", { p_booking: p.data.id, p_to: "in_progress", p_note: p.data.reason }, "The professional has been told what still needs doing.");
}
export async function requestChange(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["customer", "professional"]);
  const p = z.object({ id: uuid, description: z.string().trim().min(5, "Describe the change").max(1000), direction: z.enum(["none", "more", "less"]), amount: z.string().max(20) }).safeParse(Object.fromEntries(form)); if (!p.success) return { error: p.error.issues[0]?.message };
  const kobo = p.data.direction === "none" ? 0 : nairaToKobo(p.data.amount); if (kobo === null) return { error: "Enter the amount in naira, for example 5,000." };
  return call("request_change", { p_booking: p.data.id, p_description: p.data.description, p_delta_minor: p.data.direction === "less" ? -kobo : kobo }, "Sent. Nothing changes until the other person accepts.");
}
export async function answerChange(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["customer", "professional"]); const id = uuid.safeParse(form.get("id")); if (!id.success) return { error: "That request could not be found." };
  const yes = form.get("answer") === "yes"; return call("respond_change_request", { p_request: id.data, p_approve: yes }, yes ? "Change accepted." : "Change declined.");
}
export async function replyToReview(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireRole(["professional"]);
  const p = z.object({ id: uuid, body: z.string().trim().min(2, "Write a short reply").max(1000) }).safeParse(Object.fromEntries(form)); if (!p.success) return { error: p.error.issues[0]?.message };
  const supabase = await createClient(); const { data: pro } = await supabase.from("professional_profiles").select("id").eq("user_id", user.id).maybeSingle(); if (!pro) return { error: "Complete your profile first." };
  const { error } = await supabase.from("review_responses").insert({ review_id: p.data.id, professional_id: (pro as { id: string }).id, body: p.data.body });
  if (error) return { error: error.code === "23505" ? "You have already replied to this review." : dbMessage(error, "We could not save your reply.") };
  refresh(); return { notice: "Reply published.", ok: true };
}
