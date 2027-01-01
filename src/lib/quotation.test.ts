import { describe, expect, it } from "vitest";
import { quotationSchema, quoteTotalMinor, readItems, type DraftItem } from "./quotation";
const row = (o: Partial<DraftItem>): DraftItem => ({ kind: "labour", description: "Fix tap", quantity: "1", price: "15,000", ...o });
describe("quotation builder", () => {
  it("adds items and takes off discounts in exact kobo", () => {
    expect(quoteTotalMinor([row({}), row({ kind: "material", quantity: "2.5", price: "1,000.50" }), row({ kind: "discount", price: "500" })])).toBe(1_500_000 + 250_125 - 50_000);
  });
  it("ignores empty rows and explains mistakes by item", () => {
    expect(readItems([row({}), row({ description: "", price: "" })])).toEqual({ items: [{ kind: "labour", description: "Fix tap", quantity: 1, unit_price_minor: 1_500_000 }] });
    expect(readItems([row({}), row({ price: "abc" })])).toEqual({ error: "Item 2: enter a price in naira, for example 8,500." });
    expect(readItems([row({ quantity: "0" })])).toEqual({ error: "Item 1: check the quantity." });
    expect(readItems([])).toHaveProperty("error");
    expect(readItems([row({ kind: "discount" })])).toEqual({ error: "The total must be more than zero." });
  });
  it("needs a request or a chat with a job title, and sensible dates", () => {
    const base = { bookingId: null, conversationId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301", title: "Leaking tap", send: true, items: [row({})], scope: "", terms: "", validDays: 7, startDate: "", finishDate: "" };
    expect(quotationSchema.safeParse(base).success).toBe(true);
    expect(quotationSchema.safeParse({ ...base, title: "" }).success).toBe(false);
    expect(quotationSchema.safeParse({ ...base, conversationId: null }).success).toBe(false);
    expect(quotationSchema.safeParse({ ...base, startDate: "2027-02-02", finishDate: "2027-02-01" }).success).toBe(false);
  });
});
