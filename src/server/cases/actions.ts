"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "@/server/auth/actions";
import { requireRole } from "@/server/auth/session";
import { dbMessage } from "@/server/onboarding/common";

const say = (m: string) => m.charAt(0).toUpperCase() + m.slice(1);
/** A customer or professional answers DECA about a problem case. */
export async function replyToCase(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["customer", "professional"]);
  const paths = z.string().transform((s) => { try { return JSON.parse(s) as unknown; } catch { return null; } }).pipe(z.array(z.string().max(300)).max(8));
  const p = z.object({ id: z.string().uuid(), message: z.string().trim().max(2000), photos: paths }).safeParse(Object.fromEntries(form)); if (!p.success) return { error: "Check your message and try again." };
  const { error } = await (await createClient()).rpc("reply_dispute", { p_dispute: p.data.id, p_message: p.data.message, p_paths: p.data.photos }); if (error) return { error: say(dbMessage(error, "We could not send that. Please try again.")) };
  revalidatePath("/account", "layout"); revalidatePath("/workspace", "layout"); return { notice: "Sent to DECA.", ok: true };
}
export async function reportReview(_: FormState, form: FormData): Promise<FormState> {
  await requireRole(["professional"]); const p = z.object({ id: z.string().uuid(), reason: z.string().trim().min(5, "Say what is wrong with the review").max(500) }).safeParse(Object.fromEntries(form)); if (!p.success) return { error: p.error.issues[0]?.message };
  const { error } = await (await createClient()).rpc("report_review", { p_review: p.data.id, p_reason: p.data.reason }); return error ? { error: say(dbMessage(error)) } : { notice: "Sent. The review stays visible until DECA decides.", ok: true };
}
