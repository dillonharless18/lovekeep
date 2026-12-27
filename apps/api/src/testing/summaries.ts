import { ActionItemId, DecisionId, MemoryId } from "@lovekeep/shared";
import type { Meeting } from "../meetings/core";
import type { MeetingSummary } from "../summaries/core";
import { alexId } from "./households";

const idNumbered = (prefix: string, n: number) => `${prefix}000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const summaryFixture = (
  meeting: Pick<Meeting, "householdId" | "id">,
  summarizedAt: string,
  n: number,
): MeetingSummary => ({
  householdId: meeting.householdId,
  meetingId: meeting.id,
  summarizedAt: new Date(summarizedAt),
  transcript: {
    segments: [
      { speaker: "Speaker 1", text: "Shall we go to Asheville in the spring?" },
      { speaker: "Speaker 2", text: "Yes, and I'll book the cabin." },
    ],
  },
  decisions: [{ id: DecisionId.parse(idNumbered("1a", n)), text: "Visit Asheville in the spring" }],
  actionItems: [
    {
      id: ActionItemId.parse(idNumbered("2a", n)),
      text: "Book the cabin",
      owner: { kind: "speaker", speaker: "Speaker 2" },
      dueOn: "2026-12-12",
    },
    {
      id: ActionItemId.parse(idNumbered("2b", n)),
      text: "Ask about daycare hours",
      owner: { kind: "member", memberId: alexId },
      dueOn: null,
    },
  ],
  memories: [{ id: MemoryId.parse(idNumbered("3a", n)), text: "Wants to visit Asheville", kind: "intention" }],
});
