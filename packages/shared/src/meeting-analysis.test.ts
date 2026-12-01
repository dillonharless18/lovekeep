import { describe, expect, it } from "vitest";
import { MAX_ANALYSIS_ITEM_LENGTH, MAX_ANALYSIS_ITEMS, MeetingAnalysis } from "./meeting-analysis";

const alexsId = "5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

const analysis = {
  decisions: [{ text: "Visit Asheville in the spring" }],
  actionItems: [
    { text: "Book the cabin", owner: { kind: "speaker", speaker: "Speaker 1" }, dueOn: "2026-12-12" },
    { text: "Ask about daycare hours", owner: { kind: "member", memberId: alexsId }, dueOn: null },
    { text: "Find a babysitter", owner: null, dueOn: null },
  ],
  memories: [{ text: "Wants to visit Asheville", kind: "intention" }],
};

const actionItem = (fields: object) => ({ ...analysis, actionItems: [{ text: "Book", owner: null, dueOn: null, ...fields }] });

describe("MeetingAnalysis", () => {
  it("reads Decisions, ActionItems with an owner and a due date when there is one, and Memories with their kind", () => {
    expect(MeetingAnalysis.parse(analysis)).toEqual(analysis);
  });

  it("trims each item's text", () => {
    const parsed = MeetingAnalysis.parse({ ...analysis, decisions: [{ text: "  Visit Asheville  " }] });
    expect(parsed.decisions).toEqual([{ text: "Visit Asheville" }]);
  });

  it.each([
    ["a field it doesn't know", { ...analysis, sentiment: "warm" }],
    ["no Memories", { decisions: analysis.decisions, actionItems: analysis.actionItems }],
    ["a blank Decision", { ...analysis, decisions: [{ text: "  " }] }],
    ["an item past the length limit", { ...analysis, decisions: [{ text: "a".repeat(MAX_ANALYSIS_ITEM_LENGTH + 1) }] }],
    ["more items than the limit", { ...analysis, decisions: Array.from({ length: MAX_ANALYSIS_ITEMS + 1 }, () => ({ text: "Agreed" })) }],
    ["a Memory kind it doesn't know", { ...analysis, memories: [{ text: "Likes hiking", kind: "secret" }] }],
    ["an owner that's neither a speaker nor a Member", actionItem({ owner: { kind: "member", memberId: "Alex" } })],
    ["a due date that isn't a date", actionItem({ dueOn: "next Friday" })],
    ["a control character in a Memory", { ...analysis, memories: [{ text: "Likes\u0007 hiking", kind: "preference" }] }],
    ["a speaker owner with a control character", actionItem({ owner: { kind: "speaker", speaker: "Speaker\u202E 1" } })],
  ])("refuses %s", (_, input) => {
    expect(MeetingAnalysis.safeParse(input).success).toBe(false);
  });
});
