import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireCustomer } from "@/server/customer/queries";
import { checkPayment, paymentsReady } from "@/server/payments/service";

export const dynamic = "force-dynamic";
/** Paystack sends the customer back here. The address proves nothing: our server asks Paystack what really happened. */
export async function GET(request: Request) {
  const user = await requireCustomer(); const q = new URL(request.url).searchParams; const reference = q.get("reference") ?? q.get("trxref") ?? "";
  const go = (path: string) => new NextResponse(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store" } });
  if (!/^deca-[0-9a-f]{32}$/.test(reference)) return go("/account/bookings");
  const { data } = await (await createClient()).from("payment_transactions").select("booking_id").eq("provider_reference", reference).eq("customer_id", user.id).maybeSingle();
  if (!data) return go("/account/bookings");
  const back = `/account/bookings/${(data as { booking_id: string }).booking_id}?payment=`; const p = paymentsReady(); if (!p.ready) return go(`${back}waiting`);
  try { const r = await checkPayment(p.provider, reference); return go(back + (r === "succeeded" ? "done" : r === "pending" || r === "mismatch" ? "waiting" : "failed")); } catch { return go(`${back}waiting`); }
}
