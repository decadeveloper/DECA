"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Bell, MessageCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

type Counts = { messages: number; notifications: number };
const Dot = ({ n }: { n: number }) => (n > 0 ? <span aria-hidden="true" className="absolute right-0 top-0 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[11px] font-bold text-white">{n > 99 ? "99+" : n}</span> : null);
/** Counts refresh when the page changes, when a chat is read, and every half minute. */
export function UnreadLinks({ base, initial }: { base: string; initial: Counts }) {
  const path = usePathname(); const [c, setC] = useState(initial);
  const load = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    const { data } = await createClient().rpc("unread_counts"); if (data) setC({ messages: Number(data.messages), notifications: Number(data.notifications) });
  }, []);
  useEffect(() => setC(initial), [initial]);
  useEffect(() => { void load(); }, [path, load]);
  useEffect(() => {
    const go = () => void load(); const t = setInterval(go, 30_000); window.addEventListener("deca:chat", go); document.addEventListener("visibilitychange", go);
    return () => { clearInterval(t); window.removeEventListener("deca:chat", go); document.removeEventListener("visibilitychange", go); };
  }, [load]);
  const cls = "relative grid h-11 w-11 place-items-center rounded-full text-forest hover:bg-mint-100";
  return (
    <>
      <Link href={`${base}/messages`} className={cls} aria-label={c.messages ? `Messages, ${c.messages} unread` : "Messages"}><MessageCircle className="h-6 w-6" aria-hidden="true" /><Dot n={c.messages} /></Link>
      <Link href={`${base}/notifications`} className={cls} aria-label={c.notifications ? `Notifications, ${c.notifications} new` : "Notifications"}><Bell className="h-6 w-6" aria-hidden="true" /><Dot n={c.notifications} /></Link>
    </>
  );
}
