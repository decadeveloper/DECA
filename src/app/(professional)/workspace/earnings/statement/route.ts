import { csv, isoDate } from "@/lib/payments";
import { getStatement } from "@/server/payments/queries";
import { requireProfessional } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  await requireProfessional(); const q = new URL(request.url).searchParams; const from = isoDate(q.get("from")), to = isoDate(q.get("to")); let rows;
  try { rows = await getStatement(from, to); } catch { return new Response("We could not prepare the statement. Please try again.", { status: 503 }); }
  const n = (v: number) => (v / 100).toFixed(2);
  const body = csv([["Date", "Job", "Booking", "Payment reference", "Paid (NGN)", "Refunded (NGN)", "DECA commission (NGN)", "Your share (NGN)", "Status", "Type"], ...rows.map((r) => [r.paid_on, r.job, r.booking_reference, r.reference, n(r.amount_minor), n(r.refunded_minor), n(r.commission_minor), n(r.share_minor), r.settled ? "Job completed" : "Job not completed", r.is_sandbox ? "TEST" : "Real"])]);
  return new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="deca-statement${from ? `-${from}` : ""}${to ? `-to-${to}` : ""}.csv"`, "Cache-Control": "no-store" } });
}
