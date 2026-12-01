import { ActionItemId, DecisionId, MemoryId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { toSummariesExport, type MeetingSummary } from "./core";

const decisionId = DecisionId.parse("1a000000-0000-4000-8000-000000000001");
const bookingId = ActionItemId.parse("2a000000-0000-4000-8000-000000000001");
const daycareId = ActionItemId.parse("2b000000-0000-4000-8000-000000000001");
const memoryId = MemoryId.parse("3a000000-0000-4000-8000-000000000001");

const summary: MeetingSummary = {
  householdId: alexAndSam.id,
  meetingId: firstMeetingId,
  summarizedAt: new Date("2026-11-20T18:00:00.000Z"),
  transcript: {
    segments: [
      { speaker: "Speaker 1", text: "Shall we go to Asheville in the spring?" },
      { speaker: "Speaker 2", text: "Yes, and I'll book the cabin." },
    ],
  },
  decisions: [{ id: decisionId, text: "Visit Asheville in the spring" }],
  actionItems: [
    { id: bookingId, text: "Book the cabin", owner: { kind: "speaker", speaker: "Speaker 2" }, dueOn: "2026-12-12" },
    { id: daycareId, text: "Ask about daycare hours", owner: { kind: "member", memberId: samId }, dueOn: null },
  ],
  memories: [{ id: memoryId, text: "Wants to visit Asheville", kind: "intention" }],
};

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
            owner: { kind: "member", memberId: "6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e" },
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
