import { describe, expect, it } from "vitest";
import { bpsToPercent, csv, isoDate, percentToBps } from "./payments";

describe("payment helpers", () => {
  it("reads percentages exactly, and keeps 'not set' apart from zero", () => {
    expect(percentToBps("12.5")).toBe(1250); expect(percentToBps("10%")).toBe(1000); expect(percentToBps("0")).toBe(0); expect(percentToBps(" ")).toBeNull();
    for (const bad of ["abc", "-1", "100", "1.234", "1,5"]) expect(percentToBps(bad)).toBeUndefined();
    expect(bpsToPercent(1250)).toBe("12.5"); expect(bpsToPercent(0)).toBe("0"); expect(bpsToPercent(null)).toBe("");
  });
  it("writes safe CSV", () => {
    expect(csv([["Job", "Amount"], ['Fix "tap", sink', 250], ["=HYPERLINK(1)", -5]])).toBe('\uFEFFJob,Amount\r\n"Fix ""tap"", sink",250\r\n\'=HYPERLINK(1),-5\r\n');
  });
  it("accepts real dates only", () => { expect(isoDate("2027-01-31")).toBe("2027-01-31"); for (const v of ["2027-13-01", "31/01/2027", "", undefined]) expect(isoDate(v)).toBeNull(); });
});
