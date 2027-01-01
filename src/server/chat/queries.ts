import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { ChatHeader, ChatMessage, InboxRow } from "@/lib/chat";

// Every function checks inside the database that the signed-in person belongs to the conversation.
export async function getInbox(): Promise<InboxRow[]> {
  const { data, error } = await (await createClient()).rpc("inbox");
  if (error) throw new Error(`inbox: ${error.message}`);
  return ((data ?? []) as InboxRow[]).map((r) => ({ ...r, unread: Number(r.unread) }));
}
export async function getChat(id: string): Promise<{ header: ChatHeader; messages: ChatMessage[] } | null> {
  const supabase = await createClient();
  const [h, m] = await Promise.all([supabase.rpc("conversation_header", { p_conversation: id }), supabase.rpc("conversation_messages", { p_conversation: id })]);
  if (h.error || m.error) throw new Error(`chat: ${(h.error ?? m.error)!.message}`);
  return h.data ? { header: h.data as ChatHeader, messages: (m.data ?? []) as ChatMessage[] } : null;
}
export async function getUnreadCounts(): Promise<{ messages: number; notifications: number }> {
  const { data } = await (await createClient()).rpc("unread_counts");
  return { messages: Number(data?.messages ?? 0), notifications: Number(data?.notifications ?? 0) };
}
export type NotificationRow = { id: string; type: string; title: string; body: string | null; data: { booking_id?: string; conversation_id?: string }; read_at: string | null; created_at: string };
export async function listNotifications(userId: string): Promise<NotificationRow[]> {
  const { data, error } = await (await createClient()).from("notifications").select("id,type,title,body,data,read_at,created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(60);
  if (error) throw new Error(`notifications: ${error.message}`);
  return (data ?? []) as NotificationRow[];
}
