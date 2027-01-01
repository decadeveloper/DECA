import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { LogRow, Queue } from "@/lib/admin";

// Every read runs as the signed-in administrator; the database checks the role again.
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> { const { data, error } = await (await createClient()).rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data as T; }
export const PAGE = 25;
export const getQueue = () => rpc<Queue>("admin_queue").catch(() => null);
export type Stats = Record<"customers" | "professionals" | "approved" | "demo" | "active_bookings" | "owed_minor" | "new_customers" | "new_professionals" | "completed" | "cancelled" | "cases" | "paid_minor" | "refunded_minor" | "commission_minor" | "fee_minor" | "requests" | "agreed" | "finished" | "quotes_sent" | "quotes_accepted" | "active_customers" | "repeat_customers" | "served_customers", number>
  & { unit: "day" | "week" | "month"; test_money: boolean; quote_hours: number | null; rating: number | null; categories: { name: string; n: number }[]; series: { at: string; requests: number; completed: number; signups: number; paid_minor: number }[] };
export const getStats = (from: string, to: string) => rpc<Stats>("admin_stats", { p_from: from, p_to: to });

export type Person = { id: string; full_name: string; email: string | null; phone: string | null; role: string; status: string; created_at: string; bookings: number; cases: number; display_name: string | null; verification: string | null; total_count: number };
export const listPeople = (role: string, status: string | null, q: string, page: number) => rpc<Person[]>("admin_people", { p_role: role, p_status: status, p_query: q || null, p_limit: PAGE, p_offset: (page - 1) * PAGE });
export type AdminBooking = { id: string; reference: string; title: string; status: string; customer: string; professional: string; agreed_minor: number | null; paid_minor: number; currency: string; created_at: string; total_count: number };
export const listAdminBookings = (status: string, q: string, page: number, person: string | null = null) => rpc<AdminBooking[]>("admin_bookings", { p_status: status, p_query: q || null, p_person: person, p_limit: PAGE, p_offset: (page - 1) * PAGE });

export async function names(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const list = [...new Set(ids.filter((x): x is string => !!x))]; if (!list.length) return new Map();
  const { data } = await (await createClient()).from("profiles").select("id,full_name,email").in("id", list); return new Map(((data ?? []) as { id: string; full_name: string; email: string | null }[]).map((p) => [p.id, p.full_name || p.email || "Someone"]));
}
export async function getPerson(id: string) {
  const sb = await createClient(); const { data } = await sb.from("profiles").select("id,full_name,email,phone,role,status,created_at,location_id").eq("id", id).maybeSingle(); if (!data) return null;
  const [pro, log, bookings, place] = await Promise.all([
    sb.from("professional_profiles").select("id,slug,display_name,verification_status,is_listed,is_featured,featured_until,rating_avg,review_count,completed_jobs,verification_applications(id)").eq("user_id", id).maybeSingle(),
    sb.from("admin_audit_logs").select("id,actor_id,action,entity_type,entity_id,before_data,after_data,created_at").eq("entity_type", "profiles").eq("entity_id", id).in("action", ["suspend", "reinstate"]).order("id", { ascending: false }).limit(20),
    listAdminBookings("all", "", 1, id), data.location_id ? sb.rpc("location_label", { p_location: data.location_id }) : null]);
  const p = pro.data as unknown as { id: string; slug: string; display_name: string; verification_status: string; is_listed: boolean; is_featured: boolean; featured_until: string | null; rating_avg: number; review_count: number; completed_jobs: number; verification_applications: { id: string }[] | { id: string } | null } | null;
  const cases = await listCases("all", p ? { professional: p.id } : { customer: id }); const logs = (log.data ?? []) as LogRow[];
  return { person: data as { id: string; full_name: string; email: string | null; phone: string | null; role: string; status: string; created_at: string }, pro: p, applicationId: p ? (Array.isArray(p.verification_applications) ? p.verification_applications[0]?.id : p.verification_applications?.id) ?? null : null, logs, actors: await names(logs.map((l) => l.actor_id)), bookings, cases, place: (place?.data as string | null) ?? null };
}
export type CaseRow = { id: string; reference: string; status: string; reason: string; created_at: string; customer_id: string; assigned_admin_id: string | null; bookings: { id: string; title: string; reference: string } | null; professional_profiles: { display_name: string } | null; customerName: string; adminName: string | null };
export async function listCases(view: string, by: { customer?: string; professional?: string } = {}): Promise<CaseRow[]> {
  let q = (await createClient()).from("disputes").select("id,reference,status,reason,created_at,customer_id,assigned_admin_id,bookings(id,title,reference),professional_profiles(display_name)").limit(100);
  q = view === "open" ? q.not("status", "in", "(resolved,rejected)").order("created_at") : view === "closed" ? q.in("status", ["resolved", "rejected"]).order("resolved_at", { ascending: false }) : q.order("created_at", { ascending: false });
  if (by.customer) q = q.eq("customer_id", by.customer); if (by.professional) q = q.eq("professional_id", by.professional);
  const { data, error } = await q; if (error) throw new Error(error.message); const rows = (data ?? []) as unknown as CaseRow[]; const n = await names(rows.flatMap((r) => [r.customer_id, r.assigned_admin_id]));
  return rows.map((r) => ({ ...r, customerName: n.get(r.customer_id) ?? "Customer", adminName: r.assigned_admin_id ? n.get(r.assigned_admin_id) ?? null : null }));
}
export async function getReports() {
  const sb = await createClient();
  const [chats, reviews] = await Promise.all([
    sb.from("conversation_reports").select("id,conversation_id,reporter_id,reason,status,note,created_at,conversations(customer_id,professional_profiles(display_name))").order("status", { ascending: false }).order("created_at", { ascending: false }).limit(60),
    sb.from("review_reports").select("id,review_id,reason,status,created_at,reviews(id,rating_overall,body,status,customer_id,professional_profiles(display_name))").order("created_at", { ascending: false }).limit(60)]);
  if (chats.error || reviews.error) throw new Error((chats.error ?? reviews.error)!.message);
  const c = (chats.data ?? []) as unknown as { id: string; conversation_id: string; reporter_id: string | null; reason: string; status: string; note: string | null; created_at: string; conversations: { customer_id: string; professional_profiles: { display_name: string } | null } | null }[];
  const r = (reviews.data ?? []) as unknown as { id: string; review_id: string; reason: string; status: string; created_at: string; reviews: { id: string; rating_overall: number; body: string | null; status: string; customer_id: string; professional_profiles: { display_name: string } | null } | null }[];
  return { chats: c, reviews: r, names: await names([...c.flatMap((x) => [x.reporter_id, x.conversations?.customer_id]), ...r.map((x) => x.reviews?.customer_id)]) };
}
export type ChatCopy = { id: string; customer_id: string; customer: string; professional: string; professional_user: string; messages: { id: string; sender_id: string; kind: string; body: string; created_at: string; files: number }[] };
export const openChat = (id: string, why: string) => rpc<ChatCopy | null>("admin_open_chat", { p_conversation: id, p_why: why });

export type Category = { id: string; slug: string; name: string; description: string | null; icon: string | null; sort_order: number; is_active: boolean };
export type Requirement = { id: string; category_id: string | null; applies_to_account_type: string | null; kind: string; name: string; description: string | null; is_required: boolean; is_active: boolean };
export async function getCatalogue() {
  const sb = await createClient(); const [c, s, r] = await Promise.all([sb.from("service_categories").select("id,slug,name,description,icon,sort_order,is_active").order("sort_order").order("name"), sb.from("service_subcategories").select("id,category_id,name,is_active").order("name"), sb.from("verification_requirements").select("id,category_id,applies_to_account_type,kind,name,description,is_required,is_active").order("sort_order").order("name")]);
  const e = c.error ?? s.error ?? r.error; if (e) throw new Error(e.message);
  return { categories: (c.data ?? []) as Category[], subs: (s.data ?? []) as { id: string; category_id: string; name: string; is_active: boolean }[], requirements: (r.data ?? []) as Requirement[] };
}
export async function getSettings() {
  const sb = await createClient(); const [st, team] = await Promise.all([sb.from("locations").select("id,name,is_active").eq("level", "state").order("name"), rpc<Person[]>("admin_people", { p_role: "team", p_limit: 100 })]);
  return { states: (st.data ?? []) as { id: string; name: string; is_active: boolean }[], team };
}
export async function getLog(type: string | null, before: number | null) {
  let q = (await createClient()).from("admin_audit_logs").select("id,actor_id,action,entity_type,entity_id,before_data,after_data,created_at").order("id", { ascending: false }).limit(51); if (type) q = q.eq("entity_type", type); if (before) q = q.lt("id", before);
  const { data, error } = await q; if (error) throw new Error(error.message); const rows = (data ?? []) as LogRow[]; return { rows: rows.slice(0, 50), more: rows.length > 50, actors: await names([...rows.map((r) => r.actor_id), ...rows.filter((r) => r.entity_type === "profiles").map((r) => r.entity_id)]) };
}
