import { formatMoney } from "./money";
import { isoDate } from "./payments";

export const ADMIN_NAV = [
  { href: "/admin", label: "Overview" }, { href: "/admin/verification", label: "Verification", queue: "verification" }, { href: "/admin/people", label: "People" }, { href: "/admin/bookings", label: "Bookings" },
  { href: "/admin/cases", label: "Problems", queue: "cases" }, { href: "/admin/payments", label: "Payments", queue: "refunds" }, { href: "/admin/reports", label: "Reports", queue: "reports" },
  { href: "/admin/categories", label: "Categories" }, { href: "/admin/settings", label: "Settings" }, { href: "/admin/log", label: "Activity log" },
] as const;
export type Queue = { verification: number; cases: number; refunds: number; payments: number; reports: number };
export const isActiveAdminNav = (path: string, href: string) => (href === "/admin" ? path === href : path === href || path.startsWith(`${href}/`));

/** Lagos calendar day, as YYYY-MM-DD. */
export const lagosDay = (d: Date) => new Date(d.getTime() + 3_600_000).toISOString().slice(0, 10);
export function dateRange(sp: { from?: unknown; to?: unknown }, now = new Date()): { from: string; to: string } {
  const today = lagosDay(now); let to = isoDate(sp.to) ?? today; let from = isoDate(sp.from) ?? lagosDay(new Date(Date.parse(to) - 29 * 864e5));
  if (from > to) [from, to] = [to, from];
  const earliest = new Date(Date.parse(to) - 1095 * 864e5).toISOString().slice(0, 10); return { from: from < earliest ? earliest : from, to };
}
export const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "No data yet");
export const pageOf = (v: unknown) => Math.min(Math.max(Number.parseInt(String(v ?? "1"), 10) || 1, 1), 1000);

export const CASE_LABEL: Record<string, string> = { submitted: "New", under_review: "Being reviewed", awaiting_customer_response: "Waiting for the customer", awaiting_professional_response: "Waiting for the professional", resolution_proposed: "Way forward suggested", resolved: "Decided", rejected: "Not upheld" };
export const CASE_OPEN = ["submitted", "under_review", "awaiting_customer_response", "awaiting_professional_response", "resolution_proposed"];
export const OUTCOMES = [
  { key: "complete", label: "Job stands as complete", hint: "No refund. The professional keeps their share." },
  { key: "partial_refund", label: "Complete, with a part refund", hint: "Enter the amount below." },
  { key: "cancel", label: "Cancel the job", hint: "Everything paid goes back to the customer." },
  { key: "continue", label: "Send the professional back to finish", hint: "The job returns to In progress." },
  { key: "not_upheld", label: "Problem not upheld", hint: "The booking goes back to where it was." },
] as const;
export const REQUIREMENT_KINDS: Record<string, string> = { identity: "Identity", qualification: "Qualification", licence: "Licence", certification: "Certificate", experience_evidence: "Proof of experience", business_document: "Business document", proof_of_address: "Proof of address", other: "Other" };

const ENTITY: Record<string, string> = { profiles: "account", professional_profiles: "professional", verification_applications: "application", professional_documents: "document", service_categories: "category", service_subcategories: "subcategory", verification_requirements: "document rule", platform_settings: "setting", subscription_plans: "plan", disputes: "problem case", refunds: "refund", payouts: "payout", commissions: "commission", reviews: "review", conversations: "private chat", conversation_reports: "chat report", locations: "location" };
export const LOG_TYPES = Object.entries(ENTITY);
const VERB: Record<string, string> = { insert: "Added", update: "Changed", delete: "Deleted", suspend: "Suspended", reinstate: "Reinstated", open_chat: "Opened", open_document: "Opened", hide: "Hid", keep: "Kept", uphold: "Upheld", dismiss: "Dismissed" };
export type LogRow = { id: number; actor_id: string | null; action: string; entity_type: string; entity_id: string | null; before_data: Record<string, unknown> | null; after_data: Record<string, unknown> | null; created_at: string };
const QUIET = new Set(["updated_at", "created_at", "updated_by", "id", "rating_avg", "review_count", "completed_jobs"]);
const show = (v: unknown): string => { const s = v === null || v === undefined || v === "" ? "empty" : typeof v === "object" ? JSON.stringify(v) : String(v); return s.length > 80 ? `${s.slice(0, 77)}...` : s; };
const field = (k: string, v: unknown) => (k.endsWith("_minor") && typeof v === "number" ? formatMoney(v) : typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? new Date(v).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }) : show(v));
/** One plain sentence and the fields that changed. */
export function describeLog(r: LogRow): { title: string; changes: string[] } {
  const d = r.after_data ?? r.before_data ?? {}; const name = [d.display_name, d.full_name, d.name, d.reference, d.key].find((x) => typeof x === "string" && x) as string | undefined;
  const title = `${VERB[r.action] ?? r.action} ${ENTITY[r.entity_type] ?? r.entity_type.replace(/_/g, " ")}${name ? `: ${name}` : ""}`;
  if (r.action === "update" && r.before_data && r.after_data) return { title, changes: Object.keys(r.after_data).filter((k) => !QUIET.has(k) && JSON.stringify(r.after_data![k]) !== JSON.stringify(r.before_data![k])).map((k) => `${k.replace(/_minor$/, "").replace(/_/g, " ")}: ${field(k, r.before_data![k])} to ${field(k, r.after_data![k])}`) };
  const extra = r.after_data && !["insert", "update", "delete"].includes(r.action) ? Object.entries(r.after_data).filter(([, v]) => v).map(([k, v]) => `${k}: ${show(v)}`) : []; return { title, changes: extra };
}
export const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
