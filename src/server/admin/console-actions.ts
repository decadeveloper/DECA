"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { OUTCOMES, REQUIREMENT_KINDS, slugify } from "@/lib/admin";
import { nairaToKobo } from "@/lib/naira";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/server/auth/actions";
import { requireRole } from "@/server/auth/session";
import { dbMessage } from "@/server/onboarding/common";

const uuid = z.string().uuid(); const say = (m: string) => m.charAt(0).toUpperCase() + m.slice(1); const text = (f: FormData, k: string, max = 2000) => String(f.get(k) ?? "").trim().slice(0, max);
const admin = () => requireRole(["admin", "super_admin"]); const owner = () => requireRole(["super_admin"]); const refresh = () => revalidatePath("/", "layout");
type DbErr = { code?: string; message: string } | null;
const done = (error: DbErr, ok: string): FormState => { if (error) return { error: say(dbMessage(error)) }; refresh(); return { notice: ok, ok: true }; };
const call = async (fn: string, args: Record<string, unknown>, ok: string) => done((await (await createClient()).rpc(fn, args)).error, ok);
const idOf = (f: FormData, k = "id") => { const r = uuid.safeParse(f.get(k)); return r.success ? r.data : null; }; const GONE: FormState = { error: "That record could not be found." };

// ---------- people ----------
export async function setAccountStatus(_: FormState, f: FormData): Promise<FormState> { await admin(); const id = idOf(f); if (!id) return GONE; const on = f.get("active") === "yes"; return call("admin_set_account_status", { p_user: id, p_active: on, p_reason: text(f, "reason", 500) }, on ? "Account is active again." : "Account suspended. They can no longer sign in."); }
export async function setSponsored(_: FormState, f: FormData): Promise<FormState> { await admin(); const id = idOf(f); if (!id) return GONE; const until = f.get("stop") ? null : text(f, "until", 10); if (until !== null && !/^\d{4}-\d{2}-\d{2}$/.test(until)) return { error: "Choose the last day." }; return call("admin_set_featured", { p_professional: id, p_until: until }, until ? "Saved. Their listing now says Sponsored." : "No longer sponsored."); }
export async function setTeam(_: FormState, f: FormData): Promise<FormState> {
  await owner(); const add = f.get("add") === "yes"; let id = idOf(f);
  if (add) { const email = text(f, "email", 200).toLowerCase(); const { data } = await (await createClient()).from("profiles").select("id").ilike("email", email.replace(/([\\%_])/g, "\\$1")).maybeSingle(); id = (data as { id: string } | null)?.id ?? null; if (!id) return { error: "No account uses that email. Ask them to register as a customer first." }; }
  return id ? call("admin_set_team_role", { p_user: id, p_admin: add }, add ? "Added to the team." : "Removed from the team.") : GONE;
}
// ---------- bookings and cases ----------
export async function moveBooking(_: FormState, f: FormData): Promise<FormState> { await admin(); const id = idOf(f); const to = z.enum(["cancelled", "completed"]).safeParse(f.get("to")); if (!id || !to.success) return GONE; return call("transition_booking", { p_booking: id, p_to: to.data, p_note: text(f, "note", 500) }, to.data === "cancelled" ? "Booking cancelled. If it was paid, a refund is waiting in Payments." : "Marked as complete."); }
export async function caseStep(_: FormState, f: FormData): Promise<FormState> { await admin(); const id = idOf(f); const s = z.enum(["take", "note", "ask_customer", "ask_professional", "propose"]).safeParse(f.get("step")); if (!id || !s.success) return GONE; return call("admin_case_step", { p_dispute: id, p_step: s.data, p_body: text(f, "body") || null }, { take: "This case is yours.", note: "Note saved.", ask_customer: "Sent to the customer.", ask_professional: "Sent to the professional.", propose: "Sent to both sides." }[s.data]); }
export async function decideCase(_: FormState, f: FormData): Promise<FormState> {
  await admin(); const id = idOf(f); const o = OUTCOMES.find((x) => x.key === f.get("outcome")); if (!id) return GONE; if (!o) return { error: "Choose a decision." };
  const kobo = o.key === "partial_refund" ? nairaToKobo(text(f, "amount", 20)) : null; if (o.key === "partial_refund" && kobo === null) return { error: "Enter the refund in naira, for example 5,000." };
  const { data, error } = await (await createClient()).rpc("admin_decide_case", { p_dispute: id, p_outcome: o.key, p_notes: text(f, "notes"), p_refund_minor: kobo });
  return done(error, Number(data) > 0 ? `Decision saved. A refund of ${formatMoney(Number(data))} is ready to send in Payments.` : "Decision saved. Both sides have been told.");
}
export async function moderateReview(_: FormState, f: FormData): Promise<FormState> { await admin(); const id = idOf(f); if (!id) return GONE; const hide = f.get("hide") === "yes"; return call("admin_moderate_review", { p_review: id, p_hide: hide, p_note: text(f, "note", 500) || null }, hide ? "Review hidden." : "Review stays visible."); }
export async function closeChatReport(_: FormState, f: FormData): Promise<FormState> { await admin(); const id = idOf(f); return id ? call("admin_close_chat_report", { p_report: id, p_upheld: f.get("upheld") === "yes", p_note: text(f, "note", 500) }, "Report closed.") : GONE; }
// ---------- categories and document rules ----------
export async function saveCategory(_: FormState, f: FormData): Promise<FormState> {
  await admin(); const p = z.object({ name: z.string().trim().min(2, "Enter a name").max(60), description: z.string().trim().max(300), icon: z.string().max(40), sort: z.coerce.number().int().min(0).max(999).catch(0) }).safeParse(Object.fromEntries(f)); if (!p.success) return { error: p.error.issues[0]?.message };
  const row = { name: p.data.name, description: p.data.description || null, icon: p.data.icon || null, sort_order: p.data.sort }; const sb = await createClient(); const id = idOf(f);
  if (id) return done((await sb.from("service_categories").update({ ...row, is_active: f.get("active") === "on" }).eq("id", id)).error, "Saved.");       // the web address never changes, so old links keep working
  const slug = slugify(p.data.name); if (!slug) return { error: "Use letters or numbers in the name." };
  return done((await sb.from("service_categories").insert({ ...row, slug })).error, "Category added.");
}
export async function saveSubcategory(_: FormState, f: FormData): Promise<FormState> {
  await admin(); const name = text(f, "name", 60); const id = idOf(f), cat = idOf(f, "category"); if (name.length < 2) return { error: "Enter a name." }; const sb = await createClient();
  return id ? done((await sb.from("service_subcategories").update({ name, is_active: f.get("active") === "on" }).eq("id", id)).error, "Saved.") : cat ? done((await sb.from("service_subcategories").insert({ category_id: cat, name, slug: slugify(name) })).error, "Added.") : GONE;
}
export async function saveRequirement(_: FormState, f: FormData): Promise<FormState> {
  await admin(); const name = text(f, "name", 100), kind = String(f.get("kind")), who = String(f.get("who")); if (name.length < 3) return { error: "Name the document." }; if (!(kind in REQUIREMENT_KINDS)) return { error: "Choose the type." };
  const row = { name, description: text(f, "description", 300) || null, kind, applies_to_account_type: who === "individual" || who === "business" ? who : null, is_required: f.get("required") === "on" }; const sb = await createClient(); const id = idOf(f);
  return id ? done((await sb.from("verification_requirements").update({ ...row, is_active: f.get("active") === "on" }).eq("id", id)).error, "Saved.") : done((await sb.from("verification_requirements").insert({ ...row, category_id: idOf(f, "category") })).error, "Added.");
}
// ---------- settings ----------
export async function saveStates(_: FormState, f: FormData): Promise<FormState> {
  await admin(); const on = new Set(f.getAll("state").map(String)); const sb = await createClient(); const { data } = await sb.from("locations").select("id,is_active").eq("level", "state"); const rows = (data ?? []) as { id: string; is_active: boolean }[];
  if (!rows.some((r) => on.has(r.id))) return { error: "Keep at least one state open." };
  for (const active of [true, false]) { const ids = rows.filter((r) => on.has(r.id) === active && r.is_active !== active).map((r) => r.id); if (ids.length) { const { error } = await sb.from("locations").update({ is_active: active }).in("id", ids); if (error) return done(error, ""); } }
  refresh(); return { notice: "Saved.", ok: true };
}
