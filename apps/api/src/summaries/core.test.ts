import { describe, expect, it } from "vitest";
import { alexAndSam, alexId, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { summaryFixture } from "../testing/summaries";
import type { Meeting } from "../meetings/core";
import { shownSummary, toSummariesExport, toSummaryView, withChosenOwners } from "./core";

const summary = summaryFixture({ householdId: alexAndSam.id, id: firstMeetingId }, "2026-11-20T18:00:00.000Z", 1);

const meetingWhile = (status: Meeting["status"]): Meeting => ({
  id: firstMeetingId,
  householdId: alexAndSam.id,
  status,
  startedAt: new Date("2026-11-20T17:00:00.000Z"),
});

describe("shownSummary", () => {
  it("shows the Summary of a summarized Meeting", () => {
    expect(shownSummary(meetingWhile("summarized"), summary)).toEqual({ ok: true, value: summary });
  });

  it.each(["uploaded", "processing", "failed"] as const)("shows none while the Meeting is %s", (status) => {
    expect(shownSummary(meetingWhile(status), summary)).toEqual({ ok: false, error: "not-summarized" });
  });

  it("shows none when a summarized Meeting has no Summary kept", () => {
    expect(shownSummary(meetingWhile("summarized"), undefined)).toEqual({ ok: false, error: "not-summarized" });
  });
});

describe("withChosenOwners", () => {
  const [cabin, daycare] = summary.actionItems;
  if (!cabin || !daycare) throw new Error("The Summary has two ActionItems");

  it("puts the Member chosen in place of a speaker label, of no one, or of the Member the analysis named", () => {
    const noOnes = { ...cabin, owner: null };

    expect(withChosenOwners([cabin], [{ id: cabin.id, memberId: alexId }])).toEqual([
      { ...cabin, owner: { kind: "member", memberId: alexId } },
    ]);
    expect(withChosenOwners([noOnes, daycare], [cabin, daycare].map(({ id }) => ({ id, memberId: samId })))).toEqual([
      { ...cabin, owner: { kind: "member", memberId: samId } },
      { ...daycare, owner: { kind: "member", memberId: samId } },
    ]);
  });

  it("leaves the analysis's owner, such as the speaker label, on one with none chosen", () => {
    expect(withChosenOwners([cabin, daycare], [])).toEqual([cabin, daycare]);
  });

  it("passes over a chosen owner that matches no ActionItem of the Summary", () => {
    expect(withChosenOwners([cabin], [{ id: daycare.id, memberId: samId }])).toEqual([cabin]);
  });
});

describe("toSummaryView", () => {
  it("gives the Meeting's start with its Decisions, ActionItems and Memories, leaving the Transcript out", () => {
    const view = toSummaryView(meetingWhile("summarized"), summary, []);

    expect(view).toEqual({
      meetingId: firstMeetingId,
      startedAt: "2026-11-20T17:00:00.000Z",
      decisions: summary.decisions,
      actionItems: summary.actionItems,
      memories: summary.memories,
    });
    expect(view).not.toHaveProperty("transcript");
  });
});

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
