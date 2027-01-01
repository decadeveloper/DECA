type Env = Record<string, string | undefined>;
export type Choice = { ok: true; secret: string; webhookSecret?: string; base?: string } | { ok: false; reason: string };

/** Only Paystack TEST keys are accepted. A live key needs PAYMENTS_LIVE_ENABLED=true here AND the matching switch in the database. */
export function chooseProvider(env: Env, databaseKeyReady: boolean): Choice {
  const provider = env.PAYMENTS_PROVIDER || "paystack"; if (provider !== "paystack") return { ok: false, reason: `Unknown payment provider: ${provider}` };
  const secret = env.PAYSTACK_SECRET_KEY?.trim();
  if (!secret || secret.endsWith("xxx")) return { ok: false, reason: "PAYSTACK_SECRET_KEY is not set" };
  if (secret.startsWith("sk_live_")) { if (env.PAYMENTS_LIVE_ENABLED !== "true") return { ok: false, reason: "PAYSTACK_SECRET_KEY is a live key, and live payments are switched off. Use the key that starts with sk_test_" }; }
  else if (!secret.startsWith("sk_test_")) return { ok: false, reason: "PAYSTACK_SECRET_KEY is not a Paystack secret key. It should start with sk_test_" };
  if (!databaseKeyReady) return { ok: false, reason: "The Supabase secret key is not set" };
  const local = env.PAYSTACK_LOCAL_BASE; // automated tests only: a stand-in on this same machine, and never with a live key
  const base = local && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(local) && secret.startsWith("sk_test_") ? local : undefined;
  return { ok: true, secret, webhookSecret: env.PAYSTACK_WEBHOOK_SECRET?.trim() || undefined, base };
}
