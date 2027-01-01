import { NextResponse } from "next/server";
import { paymentsReady, processNews, webhookStore } from "@/server/payments/service";
import { handleWebhook } from "@/server/payments/webhook";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request) {
  const p = paymentsReady();
  if (!p.ready) return NextResponse.json({ error: "payments unavailable" }, { status: 503 });
  let raw: string;
  try { raw = await request.text(); } catch { return NextResponse.json({ error: "unreadable body" }, { status: 400 }); }
  const result = await handleWebhook(raw, { verifySignature: (b) => p.provider.verifyWebhook(b, request.headers), process: (n) => processNews(p.provider, n), ...webhookStore });
  return NextResponse.json(result.body, { status: result.status });
}
