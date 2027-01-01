"use client";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, Check, CheckCheck, CircleAlert, Clock, FileText, MoreVertical, Paperclip, SendHorizontal, X } from "lucide-react";
import { Avatar } from "@/components/marketplace/avatar";
import { Button } from "@/components/ui/button";
import { BookingBadge } from "@/components/ui/status-badge";
import { CHAT_MAX_FILES, CHAT_MAX_LENGTH, CHAT_MIME, chatError, clock, dayLabel, endsGroup, mergeMessages, startsDay, tickFor, validateChatFile, type ChatFile, type ChatHeader, type ChatMessage } from "@/lib/chat";
import { safeFileName } from "@/lib/files";
import { shrinkImage } from "@/lib/shrink-image";
import { createClient } from "@/lib/supabase/client";
import { openLive } from "@/lib/supabase/live";
import { cn } from "@/lib/utils";
import { SystemMessage } from "./cards";

type Picked = { key: string; file: File; preview: string | null };
const PAGE = 40;

export function Thread({ initialHeader, initialMessages, userId, base, now: startNow }: { initialHeader: ChatHeader; initialMessages: ChatMessage[]; userId: string; base: string; now: string }) {
  const id = initialHeader.id; const customer = initialHeader.i_am === "customer"; const jobHref = customer ? "/account/bookings" : "/workspace/jobs";
  const [header, setHeader] = useState(initialHeader); const [msgs, setMsgs] = useState(initialMessages); const [now, setNow] = useState(startNow);
  const [hasOlder, setHasOlder] = useState(initialMessages.length >= PAGE); const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState(""); const [picked, setPicked] = useState<Picked[]>([]); const [err, setErr] = useState<string | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({}); const [away, setAway] = useState(false); const [fresh, setFresh] = useState(0);
  const [menu, setMenu] = useState(false); const [report, setReport] = useState<null | "form" | "done">(null); const [offline, setOffline] = useState(false);
  const box = useRef<HTMLDivElement>(null); const area = useRef<HTMLTextAreaElement>(null); const pick = useRef<HTMLInputElement>(null);
  const stick = useRef(true); const keep = useRef<number | null>(null); const outbox = useRef(new Map<string, { body: string; files: File[] }>()); const seen = useRef<string | null>(null); const last = useRef(initialMessages.at(-1)?.id);

  const markRead = useCallback(async (list: ChatMessage[]) => {
    const newest = [...list].reverse().find((m) => !m.mine);
    if (!newest || seen.current === newest.id || document.visibilityState !== "visible") return;
    seen.current = newest.id;
    const { error } = await createClient().rpc("mark_conversation_read", { p_conversation: id });
    if (error) seen.current = null; else window.dispatchEvent(new Event("deca:chat"));
  }, [id]);
  const load = useCallback(async () => {
    const sb = createClient();
    const [m, h] = await Promise.all([sb.rpc("conversation_messages", { p_conversation: id }), sb.rpc("conversation_header", { p_conversation: id })]);
    setOffline(!!(m.error && h.error));
    if (h.data) setHeader(h.data as ChatHeader);
    if (m.data) { const list = m.data as ChatMessage[]; setNow(new Date().toISOString()); setMsgs((c) => mergeMessages(c, list)); void markRead(list); }
  }, [id, markRead]);

  // Live updates. If the live connection is not available, the chat checks every few seconds instead.
  useEffect(() => {
    let live = false; let n = 0;
    void markRead(initialMessages);
    const close = openLive(`chat:${id}`, (c) => c
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${id}` }, () => void load())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversation_participants", filter: `conversation_id=eq.${id}` }, () => void load()), (on) => { const was = live; live = on; if (on && !was) void load(); });
    const t = setInterval(() => { n += 1; if (document.visibilityState === "visible" && (!live || n % 5 === 0)) void load(); }, 3000);
    const wake = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", wake); window.addEventListener("online", wake);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", wake); window.removeEventListener("online", wake); close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, load]);

  // Stay at the newest message, unless the person scrolled up to read.
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    if (keep.current !== null) { el.scrollTop = el.scrollHeight - keep.current; keep.current = null; return; }
    const newest = msgs.at(-1);
    if (newest && newest.id !== last.current) { last.current = newest.id; if (!stick.current && !newest.mine) setFresh((n) => n + 1); }
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [msgs]);
  const toBottom = () => { stick.current = true; setAway(false); setFresh(0); const el = box.current; if (el) el.scrollTop = el.scrollHeight; };
  function onScroll() {
    const el = box.current!; const gap = el.scrollHeight - el.scrollTop - el.clientHeight; stick.current = gap < 80; setAway(gap > 300); if (stick.current) setFresh(0);
    if (el.scrollTop < 60 && hasOlder && !loadingOlder) void older();
  }
  async function older() {
    const first = msgs.find((m) => !m.state); if (!first) return;
    setLoadingOlder(true);
    const { data } = await createClient().rpc("conversation_messages", { p_conversation: id, p_before: first.created_at, p_limit: PAGE });
    if (data) { const list = data as ChatMessage[]; const el = box.current!; keep.current = el.scrollHeight - el.scrollTop; setHasOlder(list.length >= PAGE); setMsgs((c) => mergeMessages(c, list)); }
    setLoadingOlder(false);
  }

  // Files are private: each one gets a link that works for an hour, and only for the two people in the chat.
  const signing = useRef(new Set<string>());
  const sign = useCallback(async (paths: string[]) => {
    if (paths.length === 0) return;
    const { data } = await createClient().storage.from("message-attachments").createSignedUrls(paths, 3600);
    if (data) setUrls((u) => ({ ...u, ...Object.fromEntries(data.filter((d) => d.path && d.signedUrl).map((d) => [d.path!, d.signedUrl!] as const)) })); else paths.forEach((p) => signing.current.delete(p));
  }, []);
  useEffect(() => {
    const need = msgs.flatMap((m) => (m.state ? [] : m.files.map((f) => f.path))).filter((p) => !signing.current.has(p));
    need.forEach((p) => signing.current.add(p)); void sign(need);
  }, [msgs, sign]);
  useEffect(() => { const t = setInterval(() => void sign([...signing.current]), 50 * 60_000); return () => clearInterval(t); }, [sign]);

  async function deliver(mid: string) {
    const out = outbox.current.get(mid); if (!out) return;
    const set = (o: Partial<ChatMessage>) => setMsgs((c) => c.map((m) => (m.id === mid && m.state ? { ...m, ...o } : m)));
    set({ state: "sending", error: undefined });
    try {
      const sb = createClient(); const files: (ChatFile & { size: number })[] = [];
      for (const [n, f] of out.files.entries()) {
        const path = `${id}/${userId}/${mid}-${n}-${safeFileName(f.name, f.type)}`;
        const up = await sb.storage.from("message-attachments").upload(path, f, { contentType: f.type, upsert: false });
        if (up.error && !/exist|duplicate/i.test(up.error.message)) return set({ state: "failed", error: "The file did not upload. Check your connection and try again." });
        files.push({ path, mime: f.type, name: f.name, size: f.size });
      }
      const { error } = await sb.rpc("send_message", { p_id: mid, p_conversation: id, p_body: out.body, p_files: files });
      if (error) return set({ state: "failed", error: chatError(error) });
      outbox.current.delete(mid); set({ state: undefined, files }); await load(); window.dispatchEvent(new Event("deca:chat"));
    } catch { set({ state: "failed", error: chatError(null) }); }
  }
  function send() {
    const body = text.trim(); if (!body && picked.length === 0) return;
    const mid = crypto.randomUUID(); outbox.current.set(mid, { body, files: picked.map((p) => p.file) });
    const files = picked.map((p) => ({ path: `local:${p.key}`, mime: p.file.type, name: p.file.name }));
    setUrls((u) => ({ ...u, ...Object.fromEntries(picked.filter((p) => p.preview).map((p) => [`local:${p.key}`, p.preview!])) }));
    stick.current = true; setFresh(0);
    setMsgs((c) => [...c, { id: mid, mine: true, kind: "text", event: null, body, created_at: new Date().toISOString(), booking_id: null, files, job: null, quote: null, state: "sending" }]);
    setText(""); setPicked([]); setErr(null); if (area.current) { area.current.style.height = "auto"; area.current.focus(); }
    void deliver(mid);
  }
  async function choose(list: FileList) {
    setErr(null); const next: Picked[] = [];
    for (const raw of Array.from(list)) {
      if (picked.length + next.length >= CHAT_MAX_FILES) { setErr(`You can send up to ${CHAT_MAX_FILES} files at a time.`); break; }
      const file = await shrinkImage(raw); const bad = validateChatFile(file); if (bad) { setErr(bad); continue; }
      next.push({ key: crypto.randomUUID(), file, preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : null });
    }
    setPicked((p) => [...p, ...next]);
  }
  async function block(on: boolean) {
    setMenu(false); if (on && !window.confirm(`Block ${header.name}? Neither of you can send messages until you unblock.`)) return;
    const { error } = await createClient().rpc("set_conversation_block", { p_conversation: id, p_block: on }); if (error) setErr(chatError(error)); else { await load(); window.dispatchEvent(new Event("deca:chat")); }
  }
  async function sendReport(reason: string) { const { error } = await createClient().rpc("report_conversation", { p_conversation: id, p_reason: reason }); if (error) setErr("We could not send the report. Please try again."); else setReport("done"); }

  const open = header.jobs.find((j) => j.status === "quotation_requested"); const job = header.jobs[0];
  const quoteHref = open ? `/workspace/quotations/new?booking=${open.id}` : !job && header.has_customer_message ? `/workspace/quotations/new?conversation=${id}` : null;
  const item = "flex h-12 w-full items-center rounded-2xl px-4 text-left font-bold hover:bg-mint-100";
  return (
    <section aria-label={`Chat with ${header.name}`} className="fixed inset-0 z-40 flex h-dvh flex-col bg-canvas lg:static lg:z-auto lg:h-full lg:min-w-0">
      <header className="flex items-center gap-2 border-b border-line bg-surface px-2 py-2 pt-[max(.5rem,env(safe-area-inset-top))] lg:px-4">
        <Link href={base} aria-label="Back to chats" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-forest hover:bg-mint-100 lg:hidden"><ArrowLeft className="h-6 w-6" aria-hidden="true" /></Link>
        <Avatar name={header.name} path={header.avatar_path} className="h-11 w-11 shrink-0 text-sm" />
        <div className="min-w-0 flex-1"><h1 className="truncate text-base font-extrabold leading-tight">{header.name}</h1>{header.slug ? <Link href={`/professionals/${header.slug}`} className="text-sm text-forest-700 underline">View profile</Link> : <p className="text-sm text-ink-muted">{customer ? "Professional" : "Customer"}</p>}</div>
        <div className="relative"><button type="button" aria-label="Chat options" aria-expanded={menu} onClick={() => setMenu(!menu)} className="grid h-11 w-11 place-items-center rounded-full text-forest hover:bg-mint-100"><MoreVertical className="h-5 w-5" aria-hidden="true" /></button>
          {menu && <><button type="button" aria-label="Close options" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenu(false)} /><div className="absolute right-0 top-12 z-20 w-60 rounded-card bg-surface p-2 shadow-lift ring-1 ring-line">
            <button type="button" className={item} onClick={() => { setMenu(false); setReport("form"); }}>Report to DECA</button>
            {header.blocked === "me" ? <button type="button" className={item} onClick={() => void block(false)}>Unblock</button> : !header.blocked && <button type="button" className={cn(item, "text-danger")} onClick={() => void block(true)}>Block {header.name}</button>}</div></>}</div>
      </header>
      {job && <Link href={`${jobHref}/${job.id}`} className="flex items-center justify-between gap-3 border-b border-line bg-mint-50 px-4 py-2.5 hover:bg-mint-100"><span className="min-w-0"><b className="block truncate text-sm">{job.title}</b><span className="text-xs text-ink-muted">{job.reference}{header.jobs.length > 1 ? ` and ${header.jobs.length - 1} more` : ""}</span></span><span className="shrink-0"><BookingBadge status={job.status} /></span></Link>}

      <div className="relative min-h-0 flex-1">
        <div ref={box} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain px-3 py-4 lg:px-6" role="log" aria-label="Messages" aria-live="polite" tabIndex={0}>
          <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-end">
            {hasOlder ? <button type="button" onClick={() => void older()} className="mx-auto mb-4 h-10 rounded-control px-4 text-sm font-bold text-forest">{loadingOlder ? "Loading…" : "Show earlier messages"}</button>
              : <p className="mx-auto mb-4 max-w-xs text-center text-xs text-ink-muted">Your phone number stays private. Keep the conversation on DECA so we can help if something goes wrong.</p>}
            {msgs.map((m, i) => { const end = endsGroup(msgs, i); return (
              <div key={m.id} data-mid={m.id} className={end ? "mb-3" : "mb-1"}>
                {startsDay(msgs, i) && <p className="my-3 text-center text-xs font-bold text-ink-muted"><span suppressHydrationWarning>{dayLabel(m.created_at, now)}</span></p>}
                {m.kind === "system" ? <SystemMessage m={m} customer={customer} jobHref={jobHref} now={now} /> : <Bubble m={m} end={end} readAt={header.read_at} urls={urls} onRetry={() => void deliver(m.id)} onDiscard={() => { outbox.current.delete(m.id); setMsgs((c) => c.filter((x) => x.id !== m.id)); }} />}
              </div>); })}
          </div>
        </div>
        {(away || fresh > 0) && <button type="button" onClick={toBottom} className="absolute bottom-3 left-1/2 inline-flex h-10 -translate-x-1/2 items-center gap-1.5 rounded-control bg-forest px-4 text-sm font-bold text-white shadow-lift"><ArrowDown className="h-4 w-4" aria-hidden="true" />{fresh > 0 ? `${fresh} new` : "Newest"}</button>}
      </div>

      <footer className="border-t border-line bg-surface px-3 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3 lg:px-6"><div className="mx-auto max-w-3xl">
        {offline && <p role="status" className="mb-2 text-sm font-semibold text-warning">You seem to be offline. New messages will appear when you reconnect.</p>}
        {err && <p role="alert" className="mb-2 text-sm font-semibold text-danger">{err}</p>}
        {header.blocked ? <div className="flex flex-wrap items-center justify-between gap-3 py-1"><p className="text-sm font-semibold text-ink-muted">{header.blocked === "me" ? `You blocked ${header.name}.` : "You cannot send messages in this chat."}</p>{header.blocked === "me" && <Button type="button" size="sm" variant="secondary" onClick={() => void block(false)}>Unblock</Button>}</div> : <>
          {!customer && quoteHref && <Link href={quoteHref} className="mb-2 inline-flex h-10 items-center gap-2 rounded-control bg-mint-100 px-4 text-sm font-bold text-forest hover:bg-mint"><FileText className="h-4 w-4" aria-hidden="true" />Create quotation</Link>}
          {customer && !job && header.slug && <Link href={`/account/request?pro=${header.slug}`} className="mb-2 inline-flex h-10 items-center gap-2 rounded-control bg-mint-100 px-4 text-sm font-bold text-forest hover:bg-mint"><FileText className="h-4 w-4" aria-hidden="true" />Request a quotation</Link>}
          {picked.length > 0 && <ul className="mb-2 flex gap-2 overflow-x-auto pb-1">{picked.map((p) => <li key={p.key} className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-mint-100">{p.preview
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={p.preview} alt={p.file.name} className="h-full w-full object-cover" /> : <span className="flex h-full flex-col items-center justify-center p-1 text-center text-[11px] font-semibold text-forest"><FileText className="h-6 w-6" aria-hidden="true" /><span className="w-full truncate">{p.file.name}</span></span>}
            <button type="button" aria-label={`Remove ${p.file.name}`} onClick={() => setPicked((l) => l.filter((x) => x.key !== p.key))} className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-forest-900/80 text-white"><X className="h-4 w-4" aria-hidden="true" /></button></li>)}</ul>}
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex items-end gap-2">
            <input ref={pick} type="file" multiple accept={CHAT_MIME.join(",")} className="sr-only" aria-label="Choose photos or a PDF" tabIndex={-1} onChange={(e) => { if (e.target.files) void choose(e.target.files); e.target.value = ""; }} />
            <button type="button" aria-label="Add photos or a PDF" onClick={() => pick.current?.click()} className="grid h-12 w-11 shrink-0 place-items-center rounded-full text-forest hover:bg-mint-100"><Paperclip className="h-6 w-6" aria-hidden="true" /></button>
            <label htmlFor="chat-text" className="sr-only">Message</label>
            <textarea id="chat-text" ref={area} rows={1} value={text} maxLength={CHAT_MAX_LENGTH} placeholder="Message" enterKeyHint="send" autoComplete="off"
              onChange={(e) => { setText(e.target.value); e.target.style.height = "auto"; e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`; }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); send(); } }}
              className="max-h-[140px] min-h-12 flex-1 resize-none rounded-[1.5rem] border-2 border-line bg-canvas px-4 py-2.5 text-base leading-6 focus:border-forest-700 focus:outline-none" />
            <button type="submit" aria-label="Send" disabled={!text.trim() && picked.length === 0} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-forest text-white transition-opacity hover:bg-forest-700 disabled:opacity-40"><SendHorizontal className="h-5 w-5" aria-hidden="true" /></button>
          </form></>}
      </div></footer>

      {report && <div role="dialog" aria-modal="true" aria-label="Report to DECA" className="fixed inset-0 z-50 grid place-items-end bg-black/40 p-4 sm:place-items-center"><div className="w-full max-w-md rounded-sheet bg-surface p-6 shadow-lift">
        {report === "done" ? <><h2 className="text-xl font-extrabold">Report sent</h2><p className="mt-2 text-ink-muted">DECA will look at this conversation. You can also block {header.name} from the menu.</p><Button type="button" className="mt-5 w-full" onClick={() => setReport(null)}>Done</Button></>
          : <form onSubmit={(e) => { e.preventDefault(); void sendReport(String(new FormData(e.currentTarget).get("reason") ?? "")); }}><h2 className="text-xl font-extrabold">Report to DECA</h2><p className="mt-1 text-sm text-ink-muted">DECA reviewers will be able to read this conversation. {header.name} is not told.</p>
            <label className="mt-4 block text-sm font-bold">What is wrong?<textarea name="reason" required minLength={3} maxLength={200} rows={3} autoFocus className="mt-1 w-full rounded-2xl border-2 border-line bg-surface px-3 py-2 text-base font-normal" /></label>
            <div className="mt-4 flex gap-3"><Button type="submit" className="flex-1">Send report</Button><Button type="button" variant="secondary" onClick={() => setReport(null)}>Cancel</Button></div></form>}
      </div></div>}
    </section>
  );
}

function Bubble({ m, end, readAt, urls, onRetry, onDiscard }: { m: ChatMessage; end: boolean; readAt: string | null; urls: Record<string, string>; onRetry: () => void; onDiscard: () => void }) {
  const tick = tickFor(m, readAt); const images = m.files.filter((f) => f.mime?.startsWith("image/")), docs = m.files.filter((f) => !f.mime?.startsWith("image/"));
  const T = { sending: Clock, sent: Check, read: CheckCheck, failed: CircleAlert }[tick];
  return (
    <div className={cn("flex flex-col", m.mine ? "items-end" : "items-start")}>
      <div className={cn("max-w-[82%] overflow-hidden rounded-[1.25rem] sm:max-w-[70%]", m.mine ? "bg-forest text-white" : "bg-surface text-ink shadow-soft", end && (m.mine ? "rounded-br-md" : "rounded-bl-md"), tick === "sending" && "opacity-80")}>
        {images.length > 0 && <div className={cn("grid gap-1 p-1", images.length > 1 && "grid-cols-2")}>{images.map((f) => urls[f.path]
          // eslint-disable-next-line @next/next/no-img-element
          ? <a key={f.path} href={urls[f.path]} target="_blank" rel="noreferrer" className="block"><img src={urls[f.path]} alt={f.name ?? "Photo"} className={cn("w-full rounded-2xl object-cover", images.length > 1 ? "aspect-square" : "aspect-[4/3] w-64")} /></a>
          : <span key={f.path} className={cn("block rounded-2xl bg-mint/30", images.length > 1 ? "aspect-square w-28" : "aspect-[4/3] w-64")} aria-label="Loading photo" />)}</div>}
        {docs.map((f) => <a key={f.path} href={urls[f.path]} target="_blank" rel="noreferrer" className="m-1 flex min-h-12 items-center gap-2 rounded-2xl bg-mint/20 px-3 py-2 text-sm font-bold underline"><FileText className="h-5 w-5 shrink-0" aria-hidden="true" /><span className="min-w-0 break-all">{f.name ?? "Document.pdf"}</span></a>)}
        {m.body && <p className="whitespace-pre-wrap break-words px-4 py-2.5 leading-snug [overflow-wrap:anywhere]">{m.body}</p>}
      </div>
      {tick === "failed" ? <p role="alert" className="mt-1 flex max-w-[82%] flex-wrap items-center justify-end gap-x-3 text-sm font-semibold text-danger"><span className="text-right">{m.error}</span><button type="button" onClick={onRetry} className="h-10 font-bold underline">Try again</button><button type="button" onClick={onDiscard} className="h-10 font-bold text-ink-muted underline">Delete</button></p>
        : (end || tick === "sending") && <p className="mt-1 flex items-center gap-1 px-1 text-xs text-ink-muted"><time dateTime={m.created_at}>{clock(m.created_at)}</time>{m.mine && <><T className={cn("h-4 w-4", tick === "read" && "text-forest-700")} aria-hidden="true" /><span className={tick === "read" ? "font-semibold text-forest-700" : ""}>{tick === "sending" ? "Sending" : tick === "read" ? "Read" : "Sent"}</span></>}</p>}
    </div>
  );
}
