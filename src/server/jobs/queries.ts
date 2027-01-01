import "server-only";
import { createClient } from "@/lib/supabase/server";

// Used by both sides of a job. Row level security limits every read to the two people in the booking.
/** Opening a booking clears its notifications. */
export async function markBookingSeen(bookingId: string, userId: string): Promise<void> {
  await (await createClient()).from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", userId).is("read_at", null).contains("data", { booking_id: bookingId });
}
export type JobUpdate = { id: string; message: string | null; created_at: string; done: boolean; photos: string[] };
export type ChangeRequest = { id: string; mine: boolean; description: string; amount_delta_minor: number; status: string; created_at: string };
export type JobExtras = { updates: JobUpdate[]; changes: ChangeRequest[]; place: string | null; approvedChangesMinor: number };
export async function getJobExtras(bookingId: string, userId: string): Promise<JobExtras> {
  const supabase = await createClient();
  const [u, c, b] = await Promise.all([
    supabase.from("job_updates").select("id,message,media_paths,is_completion_evidence,created_at").eq("booking_id", bookingId).order("created_at", { ascending: false }).limit(50),
    supabase.from("booking_change_requests").select("id,requested_by,description,amount_delta_minor,status,created_at").eq("booking_id", bookingId).order("created_at", { ascending: false }).limit(30),
    supabase.from("bookings").select("location_id,approved_changes_minor").eq("id", bookingId).maybeSingle(),
  ]);
  const rows = (u.data ?? []) as { id: string; message: string | null; media_paths: string[]; is_completion_evidence: boolean; created_at: string }[];
  const paths = rows.flatMap((r) => r.media_paths); const loc = (b.data as { location_id: string | null } | null)?.location_id;
  const [signed, place] = await Promise.all([paths.length ? supabase.storage.from("job-evidence").createSignedUrls(paths, 3600) : null, loc ? supabase.rpc("location_label", { p_location: loc }) : null]);
  const url = new Map((signed?.data ?? []).filter((s) => s.path && s.signedUrl).map((s) => [s.path!, s.signedUrl]));
  return {
    updates: rows.map((r) => ({ id: r.id, message: r.message, created_at: r.created_at, done: r.is_completion_evidence, photos: r.media_paths.map((p) => url.get(p)).filter((x): x is string => !!x) })),
    changes: ((c.data ?? []) as (Omit<ChangeRequest, "mine"> & { requested_by: string })[]).map(({ requested_by, ...r }) => ({ ...r, mine: requested_by === userId })),
    place: (place?.data as string | null) ?? null, approvedChangesMinor: Number((b.data as { approved_changes_minor: number } | null)?.approved_changes_minor ?? 0),
  };
}
