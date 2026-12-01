import { MAX_AUDIO_BYTES, MemberId, type MeetingAnalysis } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import type { Meeting } from "../meetings/core";
import { alexAndSam, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { recordingVersion } from "../testing/recording";
import { AUDIO_READ_LIFETIME_MS, checkAudio, decideProcessingStart, summaryOf } from "./core";

const now = new Date("2026-11-20T18:00:00.000Z");

const uploaded: Meeting = {
  id: firstMeetingId,
  householdId: alexAndSam.id,
  status: "uploaded",
  startedAt: new Date("2026-11-20T17:00:00.000Z"),
  audioVersion: recordingVersion,
};

describe("decideProcessingStart", () => {
  it("starts an uploaded Meeting, reading its audio at the version stored at confirm, for a limited time", () => {
    expect(decideProcessingStart({ household: alexAndSam, meeting: uploaded, now })).toEqual({
      kind: "start",
      household: alexAndSam,
      meeting: uploaded,
      audioVersion: recordingVersion,
      readSlotExpiresAt: new Date(now.getTime() + AUDIO_READ_LIFETIME_MS),
    });
  });

  it.each(["in-progress", "processing", "summarized", "failed"] as const)(
    "does nothing for a Meeting %s, so no paid call is made twice",
    (status) => {
      expect(decideProcessingStart({ household: alexAndSam, meeting: { ...uploaded, status }, now })).toEqual({
        kind: "skip",
      });
    },
  );

  it("does nothing for a Meeting or a Household that's gone", () => {
    expect(decideProcessingStart({ household: alexAndSam, meeting: undefined, now })).toEqual({ kind: "skip" });
    expect(decideProcessingStart({ household: undefined, meeting: uploaded, now })).toEqual({ kind: "skip" });
  });
});

describe("checkAudio", () => {
  const slot = { url: "https://audio.fake.invalid/read", sizeBytes: 1_000, expiresAt: now };

  it("transcribes audio at the confirmed version, within the size cap", () => {
    expect(checkAudio(slot)).toEqual({ kind: "transcribe", audio: slot });
    expect(checkAudio({ ...slot, sizeBytes: MAX_AUDIO_BYTES })).toEqual({
      kind: "transcribe",
      audio: { ...slot, sizeBytes: MAX_AUDIO_BYTES },
    });
  });

  it.each([
    ["missing, or at another version", undefined, "audio-missing"],
    ["empty", { ...slot, sizeBytes: 0 }, "audio-empty"],
    ["over the size cap", { ...slot, sizeBytes: MAX_AUDIO_BYTES + 1 }, "audio-too-large"],
  ] as const)("fails audio %s before transcribing, and deletes whatever is stored", (_, audio, reason) => {
    expect(checkAudio(audio)).toEqual({ kind: "fail", failure: { reason, deleteAudio: true } });
  });
});

describe("summaryOf", () => {
  const transcript = { segments: [{ speaker: "Speaker 1", text: "Let's go to Asheville in the spring." }] };
  const analysis: MeetingAnalysis = {
    decisions: [{ text: "Visit Asheville in the spring" }],
    actionItems: [
      { text: "Book the cabin", owner: { kind: "speaker", speaker: "Speaker 1" }, dueOn: "2026-12-12" },
      { text: "Ask about daycare hours", owner: { kind: "member", memberId: samId }, dueOn: null },
      {
        text: "Find a babysitter",
        owner: { kind: "member", memberId: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b") },
        dueOn: null,
      },
    ],
    memories: [{ text: "Wants to visit Asheville", kind: "intention" }],
  };

  it("keeps the Transcript and every item with its own id, naming as owner only a Member of the Household", () => {
    const summary = summaryOf({ meeting: uploaded, household: alexAndSam, transcript, analysis, ids: makeFakeIdGenerator(), now });

    expect(summary).toEqual({
      householdId: alexAndSam.id,
      meetingId: firstMeetingId,
      summarizedAt: now,
      transcript,
      decisions: [{ id: "00000000-0000-4000-8000-000000000001", text: "Visit Asheville in the spring" }],
      actionItems: [
        {
          id: "00000000-0000-4000-8000-000000000002",
          text: "Book the cabin",
          owner: { kind: "speaker", speaker: "Speaker 1" },
          dueOn: "2026-12-12",
        },
        {
          id: "00000000-0000-4000-8000-000000000003",
          text: "Ask about daycare hours",
          owner: { kind: "member", memberId: samId },
          dueOn: null,
        },
        { id: "00000000-0000-4000-8000-000000000004", text: "Find a babysitter", owner: null, dueOn: null },
      ],
      memories: [{ id: "00000000-0000-4000-8000-000000000005", text: "Wants to visit Asheville", kind: "intention" }],
    });
  });
});
