/** What both people in a booking may see about its money. Worked out by the database. */
export type RefundStatus = "requested" | "approved" | "processing" | "completed" | "rejected" | "failed";
export type PaymentSummary = {
  currency: string; total_minor: number; paid_minor: number; due_minor: number; fee_minor: number; refunded_minor: number; can_pay: boolean; open_reference: string | null; refundable_minor: number;
  refunds: { id: string; amount_minor: number; status: RefundStatus; reason: string; note: string | null; created_at: string }[];
  payments: { id: string; reference: string; amount_minor: number; status: string; is_sandbox: boolean; paid_at: string | null; created_at: string }[];
};
export const REFUND_LABEL: Record<RefundStatus, string> = { requested: "Being reviewed", approved: "Approved, not sent yet", processing: "On its way", completed: "Sent", rejected: "Not approved", failed: "Failed" };
export const PAYMENT_LABEL: Record<string, string> = { initiated: "Started", pending: "Waiting", succeeded: "Paid", failed: "Failed", abandoned: "Not finished", partially_refunded: "Partly refunded", refunded: "Refunded" };
export const tone = (s: string): "success" | "warning" | "danger" | "neutral" => (["succeeded", "completed"].includes(s) ? "success" : ["failed", "rejected"].includes(s) ? "danger" : ["requested", "approved", "processing", "pending"].includes(s) ? "warning" : "neutral");

/** "12.5" becomes 1250 (hundredths of a percent). Empty means "not set". Undefined means it could not be read. */
export function percentToBps(input: string): number | null | undefined {
  const v = input.replace(/[%\s]/g, ""); if (v === "") return null;
  return /^\d{1,2}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : undefined;
}
export const bpsToPercent = (bps: number | null | undefined): string => (bps == null ? "" : String(bps / 100));

/** One CSV cell. Text that a spreadsheet would run as a formula is made harmless. */
export function csvCell(v: string | number | boolean | null): string {
  if (typeof v !== "string") return v == null ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
export const csv = (rows: (string | number | boolean | null)[][]): string => "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
export const isoDate = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
