import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseProvider } from "./config";
import { createPaystackProvider, paystackSignature } from "./paystack";
import { ProviderRefused } from "./types";

const secret = "sk_test_abc", body = JSON.stringify({ event: "charge.success", data: { reference: "r1" } }); const h = (o: Record<string, string>) => new Headers(o);
const timed = (s: string, t: number, b = body) => `t=${t},v1=whk_1:${createHmac("sha512", s).update(`${t}.${b}`).digest("hex")}`;
const reply = (status: number, json: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(json), { status })));
afterEach(() => vi.unstubAllGlobals());

describe("paystack webhook signature", () => {
  const p = createPaystackProvider(secret), q = createPaystackProvider(secret, { webhookSecret: "whsec_1" }); const now = 1_800_000_000_000, t = now / 1000;
  it("accepts the older signature and rejects forged, missing or altered ones", () => {
    expect(p.verifyWebhook(body, h({ "x-paystack-signature": paystackSignature(body, secret) }))).toBe(true);
    expect(p.verifyWebhook(body, h({ "x-paystack-signature": "deadbeef" }))).toBe(false); expect(p.verifyWebhook(body, h({}))).toBe(false);
    expect(p.verifyWebhook(body + " ", h({ "x-paystack-signature": paystackSignature(body, secret) }))).toBe(false);
  });
  it("accepts the newer timed signature, also while two secrets overlap", () => {
    expect(q.verifyWebhook(body, h({ "paystack-signature": timed("whsec_1", t) }), now)).toBe(true);
    expect(q.verifyWebhook(body, h({ "paystack-signature": `${timed("whsec_old", t)},${timed("whsec_1", t).split(",")[1]}` }), now)).toBe(true);
  });
  it("rejects a timed signature that is old, forged or for another body, without falling back", () => {
    const old = paystackSignature(body, secret);
    expect(q.verifyWebhook(body, h({ "paystack-signature": timed("whsec_1", t - 301) }), now)).toBe(false);
    expect(q.verifyWebhook(body, h({ "paystack-signature": timed("whsec_x", t), "x-paystack-signature": old }), now)).toBe(false);
    expect(q.verifyWebhook(body + "x", h({ "paystack-signature": timed("whsec_1", t) }), now)).toBe(false);
  });
});

describe("paystack answers", () => {
  const p = createPaystackProvider(secret);
  it("treats every unfinished status as pending", async () => {
    for (const [s, want] of [["success", "success"], ["ongoing", "pending"], ["processing", "pending"], ["queued", "pending"], ["brand-new", "pending"], ["failed", "failed"], ["abandoned", "abandoned"], ["reversed", "reversed"]]) {
      reply(200, { status: true, data: { status: s, reference: "r", amount: 5, currency: "NGN", domain: "test" } }); expect((await p.verify("r")).status).toBe(want); }
  });
  it("tells a clear refusal apart from an unknown outcome", async () => {
    reply(400, { status: false, message: "no" }); await expect(p.verify("r")).rejects.toBeInstanceOf(ProviderRefused);
    reply(500, {}); await expect(p.refund({ transactionReference: "r", reference: "x", amountMinor: 1, reason: "" })).rejects.not.toBeInstanceOf(ProviderRefused);
  });
  it("only sends customers to Paystack", () => {
    expect(p.isCheckoutUrl("https://checkout.paystack.com/abc")).toBe(true);
    for (const u of ["http://checkout.paystack.com/x", "https://paystack.com.evil.ng/x", "https://evilpaystack.com/x", "javascript:alert(1)", "http://localhost:1/x"]) expect(p.isCheckoutUrl(u)).toBe(false);
  });
});

describe("which key is allowed", () => {
  const ok = { PAYSTACK_SECRET_KEY: "sk_test_1" };
  it("accepts test keys only, unless live is switched on deliberately", () => {
    expect(chooseProvider(ok, true).ok).toBe(true); expect(chooseProvider({ ...ok, PAYSTACK_SECRET_KEY: "sk_live_1" }, true).ok).toBe(false);
    expect(chooseProvider({ ...ok, PAYSTACK_SECRET_KEY: "pk_test_1" }, true).ok).toBe(false); expect(chooseProvider(ok, false).ok).toBe(false); expect(chooseProvider({}, true).ok).toBe(false);
  });
  it("ignores a replacement address that is not this machine, and with live keys", () => {
    expect(chooseProvider({ ...ok, PAYSTACK_LOCAL_BASE: "https://evil.ng" }, true)).toMatchObject({ base: undefined });
    expect(chooseProvider({ ...ok, PAYSTACK_SECRET_KEY: "sk_live_1", PAYMENTS_LIVE_ENABLED: "true", PAYSTACK_LOCAL_BASE: "http://localhost:1" }, true)).toMatchObject({ base: undefined });
  });
});
