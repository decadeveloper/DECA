import "server-only";
import { createClient } from "@/lib/supabase/server";

export type CaseMessage = { id: string; author_id: string; audience: string; body: string; created_at: string };
export type CaseFile = { id: string; uploaded_by: string; url: string | null; created_at: string };
export type Case = { id: string; reference: string; status: string; reason: string; description: string | null; booking_id: string; customer_id: string; professional_id: string; assigned_admin_id: string | null; resolution_type: string | null; resolution_notes: string | null; refund_amount_minor: number | null; created_at: string; resolved_at: string | null; messages: CaseMessage[]; files: CaseFile[] };
/** The latest problem case on a booking, or one by its own id. Row level security decides which messages come back. */
export async function getCase(by: { booking: string } | { id: string }): Promise<Case | null> {
  const sb = await createClient(); const q = sb.from("disputes").select("id,reference,status,reason,description,booking_id,customer_id,professional_id,assigned_admin_id,resolution_type,resolution_notes,refund_amount_minor,created_at,resolved_at");
  const { data, error } = await ("id" in by ? q.eq("id", by.id) : q.eq("booking_id", by.booking)).order("created_at", { ascending: false }).limit(1).maybeSingle(); if (error) console.error("case", error.message); if (!data) return null;
  const [m, f] = await Promise.all([sb.from("dispute_messages").select("id,author_id,audience,body,created_at").eq("dispute_id", data.id).order("created_at").limit(300), sb.from("dispute_evidence").select("id,uploaded_by,storage_path,created_at").eq("dispute_id", data.id).order("created_at").limit(100)]);
  const files = (f.data ?? []) as { id: string; uploaded_by: string; storage_path: string; created_at: string }[]; const signed = files.length ? await sb.storage.from("dispute-evidence").createSignedUrls(files.map((x) => x.storage_path), 3600) : null; const url = new Map((signed?.data ?? []).map((s) => [s.path, s.signedUrl]));
  return { ...(data as Omit<Case, "messages" | "files">), messages: (m.data ?? []) as CaseMessage[], files: files.map((x) => ({ id: x.id, uploaded_by: x.uploaded_by, created_at: x.created_at, url: url.get(x.storage_path) || null })) };
}
