import "server-only";
import { headers } from "next/headers";
import { hasServiceKey, privateHash } from "@/lib/env-server";
import { createServiceClient } from "@/lib/supabase/service";

/**
 * Limits repeated attempts from one connection: on one email, and on any email. Nobody else can lock a person out of their own account,
 * because the email count is kept per connection. If the counter cannot be reached, the attempt goes ahead (Supabase has its own limits).
 */
export async function allowed(action: string, email: string, perEmail: number, perConnection: number, minutes: number): Promise<boolean> {
  if (!hasServiceKey()) return true;
  const h = await headers(); const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const key = (v: string) => `${action}:${privateHash(v)}`;
  try {
    const db = createServiceClient(); const ask = (k: string, max: number) => db.rpc("allow_action", { p_key: k, p_max: max, p_seconds: minutes * 60 });
    const r = await Promise.all([ask(key(`${ip}|${email.toLowerCase()}`), perEmail), ask(key(ip), perConnection)]);
    return r.every((x) => x.error || x.data !== false);
  } catch { return true; }
}
