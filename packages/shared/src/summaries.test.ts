import { describe, expect, it } from "vitest";
import { SummaryItems } from "./summaries";

describe("SummaryItems", () => {
  it("reads back a Summary stored before a Member could choose an ActionItem's owner", () => {
    const stored = {
      decisions: [{ id: "1a000000-0000-4000-8000-000000000001", text: "Visit Asheville in the spring" }],
      actionItems: [
        {
          id: "2a000000-0000-4000-8000-000000000001",
          text: "Book the cabin",
          owner: { kind: "speaker", speaker: "Speaker 2" },
          dueOn: "2026-12-12",
        },
        { id: "2b000000-0000-4000-8000-000000000001", text: "Ask about daycare hours", owner: null, dueOn: null },
      ],
      memories: [{ id: "3a000000-0000-4000-8000-000000000001", text: "Wants to visit Asheville", kind: "intention" }],
    };

    expect(SummaryItems.parse(stored)).toEqual(stored);
  });
});
