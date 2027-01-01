import { describe, expect, it, vi } from "vitest";
import { handleWebhook, MAX_WEBHOOK_BYTES, type WebhookDeps } from "./webhook";

const body = JSON.stringify({ event: "charge.success", data: { id: 42, reference: "r1", status: "success", amount: 5, customer: { email: "a@b.c" }, authorization: { last4: "4081" } } });
const deps = (over: Partial<WebhookDeps> = {}) => ({ verifySignature: () => true, open: vi.fn(async () => "new" as const), process: vi.fn(async () => {}), close: vi.fn(async () => {}), ...over });

describe("payment webhook handler", () => {
  it("rejects a bad signature before reading the payload", async () => {
    const d = deps({ verifySignature: () => false });
    expect((await handleWebhook(body, d)).status).toBe(401);
    expect(d.open).not.toHaveBeenCalled(); expect(d.process).not.toHaveBeenCalled();
  });
  it("rejects malformed JSON, wrong shapes and missing identifiers without throwing", async () => {
    for (const bad of ["{not json", "", "[]", "null", '"str"', '{"event":1}', '{"event":"x"}', '{"event":"x","data":{}}', '{"event":"x","data":"nope"}']) expect((await handleWebhook(bad, deps())).status).toBe(400);
  });
  it("rejects oversized bodies", async () => expect((await handleWebhook("x".repeat(MAX_WEBHOOK_BYTES + 1), deps())).status).toBe(413));
  it("passes on only the reference: never the amount or status in the message", async () => {
    const d = deps(); await handleWebhook(body, d);
    expect(d.process).toHaveBeenCalledWith({ eventType: "charge.success", reference: "r1", refundReference: null });
  });
  it("does not store card or customer details", async () => {
    const d = deps(); await handleWebhook(body, d);
    expect(d.open).toHaveBeenCalledWith({ provider: "paystack", eventId: "charge.success:42", eventType: "charge.success", payload: { id: 42, reference: "r1", refund_reference: null, status: "success" } });
  });
  it("handles an event once, and finishes one that was interrupted", async () => {
    const done = deps({ open: vi.fn(async () => "done" as const) });
    expect(await handleWebhook(body, done)).toEqual({ status: 200, body: { received: true, duplicate: true } }); expect(done.process).not.toHaveBeenCalled();
    const retry = deps({ open: vi.fn(async () => "retry" as const) }); await handleWebhook(body, retry); expect(retry.process).toHaveBeenCalledOnce();
  });
  it("asks for a retry when anything fails, and does not mark the event as finished", async () => {
    const d = deps({ process: vi.fn(async () => { throw new Error("db down"); }) });
    expect((await handleWebhook(body, d)).status).toBe(500); expect(d.close).not.toHaveBeenCalled();
    expect((await handleWebhook(body, deps({ open: vi.fn(async () => { throw new Error("x"); }) }))).status).toBe(500);
  });
  it("reads refund events, including ones without an id", async () => {
    const d = deps(); await handleWebhook(JSON.stringify({ event: "refund.processed", data: { refund_reference: "deca-rf-1", transaction_reference: "r1", status: "processed" } }), d);
    expect(d.process).toHaveBeenCalledWith({ eventType: "refund.processed", reference: "r1", refundReference: "deca-rf-1" });
    expect(d.close).toHaveBeenCalledWith({ provider: "paystack", eventId: "refund.processed:deca-rf-1", reference: "r1" });
  });
});
