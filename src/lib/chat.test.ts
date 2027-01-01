import { describe, expect, it } from "vitest";
import { chatError, clock, dayLabel, endsGroup, listTime, mergeMessages, quoteState, startsDay, tickFor, validateChatFile, type ChatMessage } from "./chat";

const msg = (id: string, at: string, o: Partial<ChatMessage> = {}): ChatMessage => ({ id, mine: true, kind: "text", event: null, body: id, created_at: at, booking_id: null, files: [], job: null, quote: null, ...o });
const now = "2027-01-01T12:00:00Z";

describe("chat helpers", () => {
  it("shows Nigerian time, including across midnight", () => {
    expect(clock("2026-12-31T23:30:00Z")).toBe("00:30");
    expect(dayLabel("2026-12-31T23:30:00Z", now)).toBe("Today");
    expect(dayLabel("2026-12-31T12:00:00Z", now)).toBe("Yesterday");
    expect(dayLabel("2026-12-29T12:00:00Z", now)).toBe("Tuesday");
    expect(dayLabel("2026-11-02T12:00:00Z", now)).toBe("2 Nov 2026");
    expect(listTime("2027-01-01T08:05:00Z", now)).toBe("09:05");
  });
  it("replaces a sending message with the saved one and keeps unsent ones last", () => {
    const merged = mergeMessages([msg("a", now, { state: "sending" }), msg("b", now, { state: "failed" })], [msg("a", now), msg("c", "2027-01-01T12:01:00Z")]);
    expect(merged.map((m) => [m.id, m.state])).toEqual([["a", undefined], ["c", undefined], ["b", "failed"]]);
  });
  it("keeps the order by time when older messages load", () => {
    expect(mergeMessages([msg("b", "2027-01-01T10:00:00Z")], [msg("a", "2027-01-01T09:00:00Z")]).map((m) => m.id)).toEqual(["a", "b"]);
  });
  it("groups bubbles by person and time, and separates days", () => {
    const l = [msg("a", "2027-01-01T10:00:00Z"), msg("b", "2027-01-01T10:01:00Z"), msg("c", "2027-01-01T10:02:00Z", { mine: false }), msg("d", "2027-01-02T10:02:00Z", { mine: false })];
    expect(l.map((_, i) => endsGroup(l, i))).toEqual([false, true, true, true]);
    expect(l.map((_, i) => startsDay(l, i))).toEqual([true, false, false, true]);
  });
  it("shows read only once the other person opened the chat after the message", () => {
    expect(tickFor(msg("a", "2027-01-01T10:00:00Z"), null)).toBe("sent");
    expect(tickFor(msg("a", "2027-01-01T10:00:00.5Z"), "2027-01-01T10:00:00Z")).toBe("sent");
    expect(tickFor(msg("a", "2027-01-01T10:00:00Z"), "2027-01-01T10:00:01+00:00")).toBe("read");
    expect(tickFor(msg("a", now, { state: "sending" }), now)).toBe("sending");
  });
  it("marks an unanswered quotation as expired after its date", () => {
    expect(quoteState({ status: "sent", valid_until: "2026-12-30T00:00:00Z" }, now)).toBe("expired");
    expect(quoteState({ status: "sent", valid_until: "2027-01-05T00:00:00Z" }, now)).toBe("waiting");
    expect(quoteState({ status: "accepted", valid_until: "2026-12-30T00:00:00Z" }, now)).toBe("accepted");
  });
  it("limits files and never shows technical errors", () => {
    expect(validateChatFile({ type: "image/jpeg", size: 10 })).toBeNull();
    expect(validateChatFile({ type: "application/zip", size: 10 })).toMatch(/PDF/);
    expect(validateChatFile({ type: "image/png", size: 11 * 1024 * 1024 })).toMatch(/10 MB/);
    expect(chatError({ code: "42501", message: "permission denied for table messages" })).not.toMatch(/table/);
    expect(chatError({ code: "P0001", message: "this conversation is blocked" })).toBe("This conversation is blocked");
  });
});
