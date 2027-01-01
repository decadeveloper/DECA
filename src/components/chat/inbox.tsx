"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/marketplace/avatar";
import { listTime, type InboxRow } from "@/lib/chat";
import { createClient } from "@/lib/supabase/client";
import { openLive } from "@/lib/supabase/live";
import { cn } from "@/lib/utils";

/** The list of chats. Updates by itself when a message arrives. */
export function Inbox({ initial, base, activeId, now: startNow, userId }: { initial: InboxRow[]; base: string; activeId?: string; now: string; userId: string }) {
  const [rows, setRows] = useState(initial); const [now, setNow] = useState(startNow);
  const root = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    if (document.visibilityState !== "visible" || root.current?.offsetParent === null) return;   // hidden behind an open chat on phones
    const { data, error } = await createClient().rpc("inbox");
    if (!error) { setRows(((data ?? []) as InboxRow[]).map((r) => ({ ...r, unread: Number(r.unread) }))); setNow(new Date().toISOString()); }
  }, []);
  useEffect(() => {
    let live = false;
    const close = openLive(`inbox:${userId}`, (c) => c.on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => void load()), (on) => { live = on; });
    let n = 0; const t = setInterval(() => { n += 1; if (!live || n % 4 === 0) void load(); }, 8000);
    const again = () => void load();
    window.addEventListener("deca:chat", again); document.addEventListener("visibilitychange", again);
    return () => { clearInterval(t); window.removeEventListener("deca:chat", again); document.removeEventListener("visibilitychange", again); close(); };
  }, [load, userId]);

  if (rows.length === 0) return <div ref={root}><p className="p-6 text-sm text-ink-muted">{base.startsWith("/account") ? "No chats yet. Open a professional's profile and tap Message." : "No chats yet. When a customer writes to you, the chat appears here."}</p></div>;
  return (
    <div ref={root}><ul className="divide-y divide-line">{rows.map((c) => (
      <li key={c.id}><Link href={`${base}/${c.id}`} aria-current={c.id === activeId ? "page" : undefined} className={cn("flex items-center gap-3 px-4 py-3.5 transition-colors", c.id === activeId ? "bg-mint-100" : "hover:bg-mint-50")}>
        <Avatar name={c.name} path={c.avatar_path} className="h-12 w-12 shrink-0 text-base" />
        <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-2"><b className="truncate">{c.name}</b><span className={cn("shrink-0 text-xs", c.unread > 0 ? "font-bold text-forest-700" : "text-ink-muted")}>{listTime(c.last_at, now)}</span></span>
          <span className="mt-0.5 flex items-center justify-between gap-2"><span className={cn("truncate text-sm", c.unread > 0 ? "font-semibold text-ink" : "text-ink-muted")}>{c.blocked ? "Blocked" : c.preview ? `${c.preview_mine ? "You: " : ""}${c.preview}` : "Say hello"}</span>
            {c.unread > 0 && <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-forest-700 px-1.5 text-xs font-bold text-white" aria-label={`${c.unread} unread`}>{c.unread > 99 ? "99+" : c.unread}</span>}</span></span>
      </Link></li>))}</ul></div>
  );
}
