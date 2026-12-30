import {
  ActionItemId,
  DecisionId,
  MAX_AUDIO_BYTES,
  MemberId,
  MemoryId,
  translations,
  type MeetingAnalysis,
} from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { MAX_PROCESSING_ATTEMPTS, PROCESSING_LEASE_MS, type Meeting } from "../meetings/core";
import { alexAndSam, alexId, samId } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import {
  AUDIO_READ_LIFETIME_MS,
  checkAudio,
  decideProcessingStart,
  processingFailure,
  summaryOf,
  summaryReadyNotification,
  summaryReadyReminder,
  summaryReadyReminderKey,
} from "./core";

const now = new Date("2026-11-20T18:00:00.000Z");

const uploaded: Meeting = {
  id: firstMeetingId,
  householdId: alexAndSam.id,
  status: "uploaded",
  startedAt: new Date("2026-11-20T17:00:00.000Z"),
};

describe("decideProcessingStart", () => {
  it("starts an uploaded Meeting, reading its audio for a limited time", () => {
    expect(decideProcessingStart({ household: alexAndSam, meeting: uploaded, now })).toEqual({
      kind: "start",
      household: alexAndSam,
      meeting: uploaded,
      members: [
        { id: alexId, name: "Alex" },
        { id: samId, name: "Sam" },
      ],
      meetingDate: "2026-11-20",
      readSlotExpiresAt: new Date(now.getTime() + AUDIO_READ_LIFETIME_MS),
      lease: { now, until: new Date(now.getTime() + PROCESSING_LEASE_MS) },
    });
  });

  it("dates the Meeting by the day it started in the Household's time zone, not in UTC or when it's processed", () => {
    const lateEvening = { ...uploaded, startedAt: new Date("2026-11-21T04:30:00.000Z") };
    const processedLater = new Date("2026-11-23T18:00:00.000Z");

    expect(decideProcessingStart({ household: alexAndSam, meeting: lateEvening, now: processedLater })).toMatchObject({
      meetingDate: "2026-11-20",
    });
  });

  const processingUntil = (processingLeaseUntil: Date | undefined): Meeting => ({
    ...uploaded,
    status: "processing",
    ...(processingLeaseUntil ? { processingLeaseUntil } : {}),
  });

  it("does nothing for a Meeting another run is processing within its lease, so no paid call is made twice", () => {
    const leaseUntil = new Date(now.getTime() + 1);

    expect(decideProcessingStart({ household: alexAndSam, meeting: processingUntil(leaseUntil), now })).toEqual({
      kind: "skip",
    });
  });

  it.each([
    ["whose lease has run out", new Date(now.getTime())],
    ["left processing with no lease", undefined],
  ])("starts again a Meeting processing %s, as the run that claimed it is gone", (_, leaseUntil) => {
    expect(decideProcessingStart({ household: alexAndSam, meeting: processingUntil(leaseUntil), now })).toMatchObject({
      kind: "start",
      lease: { now, until: new Date(now.getTime() + PROCESSING_LEASE_MS) },
    });
  });

  it.each([
    ["uploaded", undefined],
    ["processing past its lease", now],
  ] as const)(
    "gives up on a Meeting %s that processing has been attempted for as many times as it may be, under a lease of its own",
    (_, processingLeaseUntil) => {
      const attemptedEnough: Meeting = {
        ...(processingLeaseUntil ? processingUntil(processingLeaseUntil) : uploaded),
        processingAttempts: MAX_PROCESSING_ATTEMPTS,
      };

      expect(decideProcessingStart({ household: alexAndSam, meeting: attemptedEnough, now })).toEqual({
        kind: "give-up",
        lease: { now, until: new Date(now.getTime() + PROCESSING_LEASE_MS) },
      });
    },
  );

  it("starts a Meeting attempted one time fewer than that", () => {
    const meeting: Meeting = { ...uploaded, processingAttempts: MAX_PROCESSING_ATTEMPTS - 1 };

    expect(decideProcessingStart({ household: alexAndSam, meeting, now })).toMatchObject({ kind: "start" });
  });

  it("finishes a summarized Meeting by deleting any audio a run that stopped short left behind", () => {
    expect(decideProcessingStart({ household: alexAndSam, meeting: { ...uploaded, status: "summarized" }, now })).toEqual({
      kind: "delete-leftover-audio",
    });
  });

  it.each(["in-progress", "failed"] as const)(
    "does nothing for a Meeting %s",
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

  it("transcribes audio whose read slot is present, within the size cap", () => {
    expect(checkAudio(slot)).toEqual({ kind: "transcribe", audio: slot });
    expect(checkAudio({ ...slot, sizeBytes: MAX_AUDIO_BYTES })).toEqual({
      kind: "transcribe",
      audio: { ...slot, sizeBytes: MAX_AUDIO_BYTES },
    });
  });

  it.each([
    ["with no read slot", undefined, "audio-missing"],
    ["empty", { ...slot, sizeBytes: 0 }, "audio-empty"],
    ["over the size cap", { ...slot, sizeBytes: MAX_AUDIO_BYTES + 1 }, "audio-too-large"],
  ] as const)("fails audio %s before transcribing, and deletes whatever is stored", (_, audio, reason) => {
    expect(checkAudio(audio)).toEqual({ kind: "fail", failure: { reason, audio: "delete" } });
  });
});

describe("processingFailure", () => {
  it.each(["transcription-unavailable", "transcription-failed", "analysis-failed"] as const)("keeps the audio when %s, so a retry can use it", (reason) => {
    expect(processingFailure(reason)).toEqual({ reason, audio: "keep" });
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
    const ids = {
      decisions: [DecisionId.parse("00000000-0000-4000-8000-000000000001")],
      actionItems: ["2", "3", "4"].map((n) => ActionItemId.parse(`00000000-0000-4000-8000-00000000000${n}`)),
      memories: [MemoryId.parse("00000000-0000-4000-8000-000000000005")],
    };

    const summary = summaryOf({ meeting: uploaded, household: alexAndSam, transcript, analysis, ids, now });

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

  it.each([
    ["Speaker 1", { kind: "speaker", speaker: "Speaker 1" }],
    ["Speaker 3", null],
    ["speaker 1", null],
  ])("gives an ActionItem owned by %s, when only Speaker 1 is in the Transcript, the owner %j", (speaker, owner) => {
    const oneActionItem: MeetingAnalysis = {
      decisions: [],
      actionItems: [{ text: "Book the cabin", owner: { kind: "speaker", speaker }, dueOn: null }],
      memories: [],
    };
    const ids = { decisions: [], actionItems: [ActionItemId.parse("00000000-0000-4000-8000-000000000002")], memories: [] };

    const summary = summaryOf({ meeting: uploaded, household: alexAndSam, transcript, analysis: oneActionItem, ids, now });

    expect(summary.actionItems).toMatchObject([{ text: "Book the cabin", owner }]);
  });
});

describe("summaryReadyReminder", () => {
  it("is due now, keyed to its Meeting, with the summary-ready notification in the Household's language", () => {
    expect(summaryReadyReminder({ household: alexAndSam, meetingId: firstMeetingId, now })).toEqual({
      key: summaryReadyReminderKey(firstMeetingId),
      dueAt: now,
      notification: summaryReadyNotification(alexAndSam.language, firstMeetingId),
    });
  });
});

describe("summaryReadyNotification", () => {
  it("says only that the Summary is ready, from the translation catalog, and opens that Meeting's Summary", () => {
    const strings = translations.en.notifications;

    expect(summaryReadyNotification("en", firstMeetingId)).toEqual({
      title: strings.summaryReadyTitle,
      body: strings.summaryReadyBody,
      opens: { kind: "summary", meetingId: firstMeetingId },
    });
  });
});
