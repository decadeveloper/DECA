import { describe, expect, it } from "vitest";
import { dateRange, describeLog, pageOf, share, slugify, type LogRow } from "./admin";

const row = (o: Partial<LogRow>): LogRow => ({ id: 1, actor_id: null, action: "update", entity_type: "profiles", entity_id: "x", before_data: null, after_data: null, created_at: "", ...o });
describe("admin helpers", () => {
  it("defaults to the last 30 Lagos days and repairs odd input", () => {
    const now = new Date("2027-01-31T23:30:00Z"); expect(dateRange({}, now)).toEqual({ from: "2027-01-03", to: "2027-02-01" });
    expect(dateRange({ from: "2027-01-20", to: "2027-01-10" })).toEqual({ from: "2027-01-10", to: "2027-01-20" }); expect(dateRange({ from: "1900-01-01", to: "2027-01-10" }).from).toBe("2024-01-11");
  });
  it("never divides by zero", () => { expect(share(1, 0)).toBe("No data yet"); expect(share(1, 3)).toBe("33%"); });
  it("keeps page numbers sensible", () => { expect(pageOf("-3")).toBe(1); expect(pageOf("abc")).toBe(1); expect(pageOf("7")).toBe(7); });
  it("lists only real changes in the log", () => {
    expect(describeLog(row({ before_data: { full_name: "Ada", status: "active", updated_at: "1" }, after_data: { full_name: "Ada", status: "suspended", updated_at: "2" } }))).toEqual({ title: "Changed account: Ada", changes: ["status: active to suspended"] });
    expect(describeLog(row({ action: "open_chat", entity_type: "conversations", after_data: { reason: "Report" } }))).toEqual({ title: "Opened private chat", changes: ["reason: Report"] });
  });
  it("makes web-safe names", () => expect(slugify("  Solar & Inverter / Repairs ")).toBe("solar-and-inverter-repairs"));
});
