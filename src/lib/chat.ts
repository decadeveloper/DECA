import type { BookingStatus } from "./domain";

export type ChatFile = { path: string; mime: string | null; name: string | null };
export type ChatMessage = {
  id: string; mine: boolean; kind: "text" | "system"; event: string | null; body: string; created_at: string; booking_id: string | null; files: ChatFile[];
  job: { title: string; description: string | null; status: BookingStatus; place: string | null } | null;
  quote: { id: string; number: string; status: string; total_minor: number; currency: string; valid_until: string | null } | null;
  state?: "sending" | "failed"; error?: string;
};
export type ChatJob = { id: string; title: string; status: BookingStatus; reference: string; created_at: string };
export type ChatHeader = { id: string; i_am: "customer" | "professional"; name: string; avatar_path: string | null; slug: string | null; read_at: string | null; blocked: "me" | "them" | null; has_customer_message: boolean; jobs: ChatJob[] };
export type InboxRow = { id: string; name: string; avatar_path: string | null; preview: string | null; preview_mine: boolean | null; last_at: string; unread: number; blocked: boolean };

export const CHAT_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const CHAT_MAX_BYTES = 10 * 1024 * 1024;
export const CHAT_MAX_FILES = 5;
export const CHAT_MAX_LENGTH = 4000;
export function validateChatFile(f: { type: string; size: number }): string | null {
  if (!(CHAT_MIME as readonly string[]).includes(f.type)) return "You can send JPG, PNG or WebP photos, and PDF files.";
  if (f.size <= 0) return "That file is empty.";
  return f.size > CHAT_MAX_BYTES ? "Files must be 10 MB or smaller." : null;
}

// Everything is shown in Nigerian time (UTC+1, no daylight saving), so phones and the server always agree.
const lagos = (iso: string) => new Date(new Date(iso).getTime() + 3_600_000);
const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const dayKey = (iso: string) => lagos(iso).toISOString().slice(0, 10);
export const clock = (iso: string) => { const d = lagos(iso); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
export function dayLabel(iso: string, now: string): string {
  const d = lagos(iso); const diff = Math.round((Date.parse(dayKey(now)) - Date.parse(dayKey(iso))) / 86_400_000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return DAYS[d.getUTCDay()]!;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${d.getUTCFullYear() === lagos(now).getUTCFullYear() ? "" : ` ${d.getUTCFullYear()}`}`;
}
/** Time for today, otherwise the day. Used in the chat list. */
export const listTime = (iso: string, now: string) => (dayLabel(iso, now) === "Today" ? clock(iso) : dayLabel(iso, now));

/** Messages from the database replace local copies with the same id; unsent local messages stay at the end. */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  const all = [...byId.values()]; const local = all.filter((m) => m.state), saved = all.filter((m) => !m.state);
  return [...saved.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1)), ...local];
}
/** Bubbles from the same person within five minutes sit together, with one time under the last one. */
export function endsGroup(list: ChatMessage[], i: number): boolean {
  const a = list[i], b = list[i + 1];
  return !a || !b || a.kind !== b.kind || a.mine !== b.mine || Date.parse(b.created_at) - Date.parse(a.created_at) > 300_000 || dayKey(a.created_at) !== dayKey(b.created_at);
}
export const startsDay = (list: ChatMessage[], i: number) => i === 0 || dayKey(list[i - 1]!.created_at) !== dayKey(list[i]!.created_at);
export type Tick = "sending" | "failed" | "sent" | "read";
export const tickFor = (m: ChatMessage, readAt: string | null): Tick => m.state ?? (readAt && Date.parse(readAt) >= Date.parse(m.created_at) ? "read" : "sent");
export function quoteState(q: { status: string; valid_until: string | null }, now: string): "waiting" | "accepted" | "declined" | "withdrawn" | "expired" {
  if (q.status === "accepted") return "accepted";
  if (q.status === "rejected") return "declined";
  if (q.status === "withdrawn") return "withdrawn";
  return q.status === "expired" || (q.valid_until !== null && Date.parse(q.valid_until) < Date.parse(now)) ? "expired" : "waiting";
}
/** Our own database messages are written for people; anything else gets a plain fallback. */
export function chatError(e: { code?: string; message: string } | null | undefined): string {
  if (e?.code === "P0001") return e.message.charAt(0).toUpperCase() + e.message.slice(1);
  return "Not sent. Check your connection and try again.";
}
