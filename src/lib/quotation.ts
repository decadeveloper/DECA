import { z } from "zod";
import { nairaToKobo } from "./naira";

export const ITEM_KINDS = [{ key: "labour", label: "Labour" }, { key: "material", label: "Materials" }, { key: "additional", label: "Extra charge" }, { key: "discount", label: "Discount" }] as const;
export type ItemKind = (typeof ITEM_KINDS)[number]["key"];
export type DraftItem = { kind: ItemKind; description: string; quantity: string; price: string };
export type SavedItem = { kind: ItemKind; description: string; quantity: number; unit_price_minor: number };
const quantity = (v: string) => (/^\d{1,4}(\.\d{1,2})?$/.test(v.trim()) && Number(v) > 0 ? Number(v) : null);
export const lineMinor = (i: DraftItem) => { const q = quantity(i.quantity), p = nairaToKobo(i.price); return q !== null && p !== null ? Math.round(q * p) : 0; };
export const quoteTotalMinor = (items: DraftItem[]) => items.reduce((sum, i) => sum + (i.kind === "discount" ? -1 : 1) * lineMinor(i), 0);

/** Turns what was typed into exact kobo amounts, or explains what to fix. Empty rows are ignored. */
export function readItems(items: DraftItem[]): { items: SavedItem[] } | { error: string } {
  const rows = items.filter((i) => i.description.trim() !== "" || i.price.trim() !== "");
  if (rows.length === 0) return { error: "Add at least one item with a price." };
  const out: SavedItem[] = [];
  for (const [n, i] of rows.entries()) {
    const q = quantity(i.quantity), p = nairaToKobo(i.price);
    if (i.description.trim() === "") return { error: `Item ${n + 1}: say what it is for.` };
    if (q === null) return { error: `Item ${n + 1}: check the quantity.` };
    if (p === null) return { error: `Item ${n + 1}: enter a price in naira, for example 8,500.` };
    out.push({ kind: i.kind, description: i.description.trim().slice(0, 200), quantity: q, unit_price_minor: p });
  }
  return quoteTotalMinor(rows) > 0 ? { items: out } : { error: "The total must be more than zero." };
}
const empty = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const date = z.preprocess(empty, z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional());
export const quotationSchema = z.object({
  bookingId: z.string().uuid().nullable(), conversationId: z.string().uuid().nullable(), title: z.string().trim().max(120), send: z.boolean(),
  items: z.array(z.object({ kind: z.enum(["labour", "material", "additional", "discount"]), description: z.string().max(200), quantity: z.string().max(10), price: z.string().max(20) })).max(30, "Use up to 30 items"),
  scope: z.string().trim().max(3000), terms: z.string().trim().max(2000), validDays: z.coerce.number().int().min(1).max(60), startDate: date, finishDate: date,
}).refine((d) => d.bookingId || d.conversationId, "Open this from a request or a chat")
  .refine((d) => d.bookingId || d.title.length >= 3, "Give the job a short title")
  .refine((d) => !d.startDate || !d.finishDate || d.finishDate >= d.startDate, "The finish date cannot be before the start date");
export type QuotationInput = z.input<typeof quotationSchema>;
