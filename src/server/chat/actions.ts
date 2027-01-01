"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/server/auth/session";

/** "Message" on a professional's profile: opens the chat with them, creating it the first time. */
export async function startChat(form: FormData): Promise<void> {
  await requireRole(["customer"]);
  const p = z.object({ professionalId: z.string().uuid(), slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80) }).safeParse(Object.fromEntries(form));
  if (!p.success) redirect("/explore");
  const { data, error } = await (await createClient()).rpc("start_conversation", { p_professional: p.data.professionalId });
  if (error || !data) redirect(`/professionals/${p.data.slug}?chat=unavailable`);
  revalidatePath("/account", "layout"); redirect(`/account/messages/${data as string}`);
}
export async function markNotificationsRead(): Promise<void> {
  const user = await requireRole(["customer", "professional"]);
  await (await createClient()).from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).is("read_at", null);
  revalidatePath(user.role === "customer" ? "/account" : "/workspace", "layout");
}
