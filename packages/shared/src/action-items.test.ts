import { describe, expect, it } from "vitest";
import { NewActionItem } from "./action-items";
import { MAX_ANALYSIS_ITEM_LENGTH } from "./meeting-analysis";

const bookTheCabin = { text: "Book the cabin", owner: "5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d", dueOn: "2026-12-12" };

describe("NewActionItem", () => {
  it("takes a task, the Member who owns it and an optional due date, trimming the text", () => {
    expect(NewActionItem.parse({ ...bookTheCabin, text: "  Book the cabin " })).toEqual(bookTheCabin);
    expect(NewActionItem.parse({ ...bookTheCabin, dueOn: null })).toEqual({ ...bookTheCabin, dueOn: null });
  });

  it.each([
    ["no text", { text: "  " }],
    ["text over the limit", { text: "a".repeat(MAX_ANALYSIS_ITEM_LENGTH + 1) }],
    ["hidden characters", { text: "Book \u202Enibac" }],
    ["no owner", { owner: null }],
    ["a day that doesn't exist", { dueOn: "2026-02-30" }],
  ])("refuses %s", (_, change) => {
    expect(NewActionItem.safeParse({ ...bookTheCabin, ...change }).success).toBe(false);
  });
});
