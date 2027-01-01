import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "./client";

/**
 * Opens a live channel as the signed-in person. The sign-in must be attached BEFORE joining: a channel that joins
 * without it looks connected but receives nothing, because row level security hides every change from it.
 */
export function openLive(name: string, listen: (c: RealtimeChannel) => RealtimeChannel, onState: (live: boolean) => void): () => void {
  const sb = createClient(); let closed = false; let ch: RealtimeChannel | null = null;
  void (async () => {
    const { data } = await sb.auth.getSession(); const token = data.session?.access_token;
    if (closed || !token) return;
    await sb.realtime.setAuth(token); if (closed) return;
    ch = listen(sb.channel(name)).subscribe((s) => { if (!closed) onState(s === "SUBSCRIBED"); });
  })().catch(() => onState(false));
  return () => { closed = true; if (ch) void sb.removeChannel(ch); };
}
