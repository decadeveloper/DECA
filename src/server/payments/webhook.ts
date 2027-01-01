import { z } from "zod";

/** Maximum accepted webhook body (bytes). Provider events are small; anything larger is rejected before parsing. */
export const MAX_WEBHOOK_BYTES = 256 * 1024;

const id = z.union([z.string().min(1).max(200), z.number()]);
const payloadSchema = z.object({
  event: z.string().min(1).max(100),
  data: z.object({ id: id.optional(), reference: z.string().min(1).max(200).nullish(), refund_reference: z.string().min(1).max(200).nullish(), transaction_reference: z.string().min(1).max(200).nullish(), status: z.string().max(60).nullish() }).passthrough(),
}).passthrough();

/** What the rest of the system is told: which event, and which reference to go and ask the provider about. Never amounts or statuses. */
export type PaymentNews = { eventType: string; reference: string | null; refundReference: string | null };
export type WebhookDeps = {
  verifySignature: (rawBody: string) => boolean;
  /** Stores the event once. "done" means it was already handled; "retry" means an earlier attempt did not finish. */
  open: (e: { provider: string; eventId: string; eventType: string; payload: Record<string, unknown> }) => Promise<"new" | "retry" | "done">;
  process: (news: PaymentNews) => Promise<void>;
  close: (e: { provider: string; eventId: string; reference: string | null }) => Promise<void>;
};
export type WebhookResult = { status: number; body: Record<string, unknown> };

/** Authenticate, check the shape, store once, act, mark as done. Any failure after storing returns 500 so the provider sends it again. */
export async function handleWebhook(rawBody: string, deps: WebhookDeps, provider = "paystack"): Promise<WebhookResult> {
  if (Buffer.byteLength(rawBody, "utf8") > MAX_WEBHOOK_BYTES) return { status: 413, body: { error: "payload too large" } };
  if (!deps.verifySignature(rawBody)) return { status: 401, body: { error: "invalid signature" } };

  let json: unknown;
  try { json = JSON.parse(rawBody); } catch { return { status: 400, body: { error: "malformed json" } }; }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) return { status: 400, body: { error: "unexpected payload shape" } };

  const { event, data } = parsed.data; const isRefund = event.startsWith("refund.");
  const refundReference = isRefund ? data.refund_reference ?? data.reference ?? null : null;
  const reference = data.transaction_reference ?? (isRefund ? null : data.reference ?? null);
  const key = data.id ?? refundReference ?? reference;
  if (key === null || key === undefined) return { status: 400, body: { error: "missing event identifier" } };
  const eventId = `${event}:${key}`;
  try {
    // Only what is needed to trace the event is kept: no card, name or email details.
    const state = await deps.open({ provider, eventId, eventType: event, payload: { id: data.id ?? null, reference, refund_reference: refundReference, status: data.status ?? null } });
    if (state === "done") return { status: 200, body: { received: true, duplicate: true } };
    await deps.process({ eventType: event, reference, refundReference });
    await deps.close({ provider, eventId, reference });
    return { status: 200, body: { received: true, duplicate: false } };
  } catch {
    return { status: 500, body: { error: "could not process event" } };
  }
}
