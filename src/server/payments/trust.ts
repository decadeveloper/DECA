import type { VerifyResult } from "./types";

/**
 * The only acceptable basis for treating a payment as paid: the provider's own answer, asked for by our server.
 * Browser redirects, query strings and webhook bodies are NOT evidence. The database repeats the amount, currency and test/live checks.
 */
export function isPaymentConfirmed(result: VerifyResult, expected: { amountMinor: number; currency: string; reference: string }): boolean {
  return result.status === "success" && result.reference === expected.reference
    && result.amountMinor === expected.amountMinor && result.currency === expected.currency;
}
