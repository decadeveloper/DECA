import "server-only";
import { createPaystackProvider } from "./paystack";
import { hasServiceKey } from "@/lib/env-server";
import { chooseProvider } from "./config";
import type { ProviderLookup } from "./types";

/** Returns an explicit unavailable state instead of pretending a live integration exists. */
export function getPaymentProvider(): ProviderLookup {
  const c = chooseProvider(process.env, hasServiceKey()); if (!c.ok) return { available: false, reason: c.reason };
  return { available: true, provider: createPaystackProvider(c.secret, { webhookSecret: c.webhookSecret, base: c.base }) };
}

/** Protected payments (custody/escrow-like behaviour) stay off until a partner and legal structure are confirmed. */
export function protectedPaymentsEnabled(): boolean {
  return process.env.PROTECTED_PAYMENTS_ENABLED === "true";
}
