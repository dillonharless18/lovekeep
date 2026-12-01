import { describe, expect, it } from "vitest";
import { alexAndSam } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { summaryFixture } from "../testing/summaries";
import { toSummariesExport } from "./core";

const summary = summaryFixture({ householdId: alexAndSam.id, id: firstMeetingId }, "2026-11-20T18:00:00.000Z", 1);

describe("toSummariesExport", () => {
  it("writes each Summary's Meeting, when it was made, its Transcript and every item", () => {
    expect(toSummariesExport([summary])).toEqual([
      {
        meetingId: "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
        summarizedAt: "2026-11-20T18:00:00.000Z",
        transcript: {
          segments: [
            { speaker: "Speaker 1", text: "Shall we go to Asheville in the spring?" },
            { speaker: "Speaker 2", text: "Yes, and I'll book the cabin." },
          ],
        },
        decisions: [{ id: "1a000000-0000-4000-8000-000000000001", text: "Visit Asheville in the spring" }],
        actionItems: [
          {
            id: "2a000000-0000-4000-8000-000000000001",
            text: "Book the cabin",
            owner: { kind: "speaker", speaker: "Speaker 2" },
            dueOn: "2026-12-12",
          },
          {
            id: "2b000000-0000-4000-8000-000000000001",
            text: "Ask about daycare hours",
            owner: { kind: "member", memberId: "5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d" },
            dueOn: null,
          },
        ],
        memories: [{ id: "3a000000-0000-4000-8000-000000000001", text: "Wants to visit Asheville", kind: "intention" }],
      },
    ]);
  });

  it("writes nothing for a Household with no Summaries", () => {
    expect(toSummariesExport([])).toEqual([]);
  });
});
