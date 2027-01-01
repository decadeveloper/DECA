import { createHmac, timingSafeEqual } from "node:crypto";
import { ProviderRefused, type Bank, type InitializeInput, type PaymentProvider, type RefundResult, type RefundState, type VerifyResult } from "./types";

const LIVE_BASE = "https://api.paystack.co";
const hmac = (key: string, body: string) => createHmac("sha512", key).update(body).digest("hex");
export const paystackSignature = (rawBody: string, secret: string): string => hmac(secret, rawBody);
function same(a: string, b: string): boolean { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }

/** Newer header: `t=<unix seconds>,v1=<key id>:<hex>` signed over `<t>.<raw body>`. Two v1 values appear while a secret is being changed. */
export function verifyTimedSignature(rawBody: string, header: string, signingSecret: string, nowSeconds: number): boolean {
  const parts = header.split(",").map((p) => p.trim()); const t = parts.find((p) => p.startsWith("t="))?.slice(2) ?? "";
  if (!/^\d{1,12}$/.test(t) || Math.abs(nowSeconds - Number(t)) > 300) return false;
  const expected = hmac(signingSecret, `${t}.${rawBody}`);
  return parts.filter((p) => p.startsWith("v1=")).some((p) => same(p.slice(p.lastIndexOf(":") + 1).replace(/^v1=/, ""), expected));
}

const STATUS: Record<string, VerifyResult["status"]> = { success: "success", failed: "failed", abandoned: "abandoned", reversed: "reversed" };
const REFUND: RefundState[] = ["pending", "processing", "processed", "failed", "needs-attention"];
type Json = { status?: boolean; message?: string; data?: unknown };

export function createPaystackProvider(secret: string, options: { webhookSecret?: string; base?: string } = {}): PaymentProvider {
  const base = options.base ?? LIVE_BASE; const headers = { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" };
  async function call(path: string, init?: { method: "POST"; body: unknown }): Promise<Json> {
    const res = await fetch(`${base}${path}`, { method: init?.method ?? "GET", headers, body: init ? JSON.stringify(init.body) : undefined, signal: AbortSignal.timeout(15_000), cache: "no-store" });
    const json = (await res.json().catch(() => ({}))) as Json;
    if (res.ok && json.status) return json;
    const message = `Paystack: ${String(json.message ?? res.status).slice(0, 200)}`;
    if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new ProviderRefused(message);   // a clear no; 5xx and 429 leave the outcome unknown
    throw new Error(message);
  }
  const refundResult = (d: Record<string, unknown>, reference: string): RefundResult => ({ reference, state: REFUND.includes(d.status as RefundState) ? (d.status as RefundState) : "pending", amountMinor: d.amount == null ? null : Number(d.amount) });
  return {
    id: "paystack",
    isSandbox: secret.startsWith("sk_test_"),
    async initialize(i: InitializeInput) {
      const { data } = await call("/transaction/initialize", { method: "POST", body: { email: i.email, amount: String(i.amountMinor), currency: i.currency, reference: i.reference, callback_url: i.callbackUrl, metadata: JSON.stringify(i.metadata ?? {}) } });
      const d = data as { authorization_url: string; reference: string }; return { authorizationUrl: d.authorization_url, reference: d.reference };
    },
    async verify(reference) {
      const { data } = await call(`/transaction/verify/${encodeURIComponent(reference)}`);
      const d = data as { reference: string; status: string; amount: number; currency: string; paid_at?: string | null; fees?: number | null; channel?: string | null; domain?: string };
      return { reference: d.reference, status: STATUS[d.status] ?? "pending", amountMinor: Number(d.amount), currency: d.currency, paidAt: d.paid_at ?? null, feeMinor: Number(d.fees ?? 0), channel: d.channel ?? null, sandbox: d.domain === "test" };
    },
    async refund(i) {
      const { data } = await call("/refund", { method: "POST", body: { transaction: i.transactionReference, amount: i.amountMinor, reference: i.reference, merchant_note: i.reason.slice(0, 200) } });
      return refundResult(data as Record<string, unknown>, i.reference);
    },
    async getRefund(reference) {
      const { data } = await call(`/refund?reference=${encodeURIComponent(reference)}`);
      const rows = (Array.isArray(data) ? data : []) as Record<string, unknown>[];
      const hit = rows.find((r) => r.reference === reference || r.refund_reference === reference); return hit ? refundResult(hit, reference) : null;
    },
    async listBanks() {
      const { data } = await call("/bank?country=nigeria&currency=NGN&perPage=100"); const seen = new Set<string>(); const out: Bank[] = [];
      for (const b of data as { name: string; code: string; active?: boolean }[]) if (b.active !== false && !seen.has(b.code)) { seen.add(b.code); out.push({ name: b.name, code: b.code }); }
      return out.sort((a, b) => a.name.localeCompare(b.name));
    },
    async createRecipient(i) {
      const { data } = await call("/transferrecipient", { method: "POST", body: { type: "nuban", name: i.name, account_number: i.accountNumber, bank_code: i.bankCode, currency: "NGN" } });
      const d = data as { recipient_code: string; name?: string; details?: { account_name?: string | null; bank_name?: string } };
      return { code: d.recipient_code, accountName: d.details?.account_name || d.name || i.name, bankName: d.details?.bank_name ?? "" };
    },
    verifyWebhook(rawBody, h, now = Date.now()) {
      const timed = h.get("paystack-signature");
      if (timed && options.webhookSecret) return verifyTimedSignature(rawBody, timed, options.webhookSecret, Math.floor(now / 1000));
      const old = h.get("x-paystack-signature"); return !!old && same(old, hmac(secret, rawBody));    // still sent while the account has a secret key
    },
    isCheckoutUrl(url) {
      try { const u = new URL(url); return (u.protocol === "https:" && (u.hostname === "paystack.com" || u.hostname.endsWith(".paystack.com"))) || (base !== LIVE_BASE && u.origin === new URL(base).origin); } catch { return false; }
    },
  };
}
