import { HouseholdId, MeetingId, MemberId, PAST_MEETINGS_PAGE_SIZE, type ProcessingFailureReason } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { processMeetingJob } from "../testing/meetings";
import { alexsPhone, alexsTablet, samsPhone } from "../testing/phones";
import {
  afterProcessing,
  decideAudioSweep,
  decideGoneHouseholdsAudio,
  decideUnusedAudio,
  endedIfOverdue,
  dailyMeetingsWindow,
  dailyMeetingsWindowUpTo,
  decideConfirmationAfterConflict,
  decideEnding,
  decideUploadConfirmation,
  decideUploadSlot,
  slotLeftUnused,
  decideRecordingDiscard,
  decideReveal,
  latestRevealOfEach,
  decideRetry,
  decideRetryAfterConflict,
  MAX_PROCESSING_ATTEMPTS,
  decideProcessingReclaim,
  PROCESSING_LEASE_MS,
  UNCLAIMED_UPLOAD_RECLAIMED_AFTER_MS,
  retried,
  pastMeetingsPage,
  pastMeetingsQuery,
  recordConsent,
  startUnscheduledMeeting,
  toMeetingsExport,
  toMeetingView,
  type Consent,
  type Meeting,
} from "./core";

const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex" };
const sam = { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam" };
const now = new Date("2026-11-20T17:05:00Z");

const meeting: Meeting = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  householdId: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  status: "in-progress",
  startedAt: new Date("2026-11-20T17:00:00Z"),
};

describe("decideReveal", () => {
  it("records a Member's own Reveal at this moment while the Meeting is in progress, and none once it is over", () => {
    expect(decideReveal(meeting, sam.id, now)).toEqual({ ok: true, value: { memberId: sam.id, givenAt: now } });
    for (const status of ["ended", "uploaded", "processing", "summarized", "failed"] as const) {
      expect(decideReveal({ ...meeting, status }, sam.id, now)).toEqual({ ok: false, error: "meeting-not-in-progress" });
    }
  });
});

describe("latestRevealOfEach", () => {
  it("keeps each Member's latest Reveal, one per Member, in a steady order", () => {
    const earlier = new Date("2026-11-13T17:05:00Z");
    const samsEarlier = { memberId: sam.id, givenAt: earlier };
    const samsLatest = { memberId: sam.id, givenAt: now };
    const alexs = { memberId: alex.id, givenAt: earlier };

    expect(latestRevealOfEach([samsLatest, alexs, samsEarlier])).toEqual([alexs, samsLatest]);
    expect(latestRevealOfEach([])).toEqual([]);
  });
});

describe("recordConsent", () => {
  it("records every Member's names, the Recording Member and the time", () => {
    expect(recordConsent({ meeting, members: [alex, sam], phone: samsPhone, now })).toEqual({
      kind: "record",
      consent: { givenAt: now, recordingMemberId: sam.id, members: [alex, sam] },
    });
  });

  it.each([
    { which: "the starter's phone, when none is stored", startedOn: { memberId: alex.id }, phone: alexsPhone, stored: alexsPhone.phoneId },
    { which: "nothing, when one is stored", startedOn: alexsPhone, phone: alexsPhone, stored: undefined },
    { which: "nothing, when the phone sends no id", startedOn: { memberId: alex.id }, phone: { memberId: alex.id }, stored: undefined },
  ])("gives the Meeting $which", ({ startedOn, phone, stored }) => {
    const recording = recordConsent({ meeting: { ...meeting, startedOn }, members: [alex, sam], phone, now });

    expect(recording.kind === "record" && recording.startersPhoneId).toBe(stored);
  });

  it("keeps the Consent already given rather than giving it again", () => {
    const given: Consent = { givenAt: new Date("2026-11-20T17:01:00Z"), recordingMemberId: alex.id, members: [alex, sam] };

    expect(
      recordConsent({ meeting: { ...meeting, consent: given }, members: [alex, sam], phone: alexsPhone, now }),
    ).toEqual({ kind: "already-recorded", consent: given });
  });

  it("gives no Consent for a Meeting that ended without it", () => {
    expect(
      recordConsent({ meeting: { ...meeting, status: "ended" }, members: [alex, sam], phone: alexsPhone, now }),
    ).toEqual({ kind: "refused", reason: "meeting-not-in-progress" });
  });

  it("gives no Consent for a Meeting that's no longer in progress", () => {
    expect(
      recordConsent({ meeting: { ...meeting, status: "uploaded" }, members: [alex, sam], phone: samsPhone, now }),
    ).toEqual({ kind: "refused", reason: "meeting-not-in-progress" });
  });

  it("keeps the Consent of a Meeting that's no longer in progress", () => {
    const given: Consent = { givenAt: new Date("2026-11-20T17:01:00Z"), recordingMemberId: alex.id, members: [alex, sam] };

    expect(
      recordConsent({
        meeting: { ...meeting, status: "uploaded", consent: given },
        members: [alex, sam],
        phone: alexsPhone,
        now,
      }),
    ).toEqual({ kind: "already-recorded", consent: given });
  });
});

describe("a Meeting in progress on another phone", () => {
  const held: Meeting = { ...meeting, startedOn: alexsPhone };

  it.each([
    { asking: "the partner's phone", phone: samsPhone, reason: "on-partners-phone" },
    { asking: "the same Member's other phone", phone: alexsTablet, reason: "on-your-other-phone" },
  ])("can't be started or consented to from $asking, before Consent or after", ({ phone, reason }) => {
    for (const inProgress of [held, { ...held, consent: alexsConsent }]) {
      expect(
        startUnscheduledMeeting({ inProgress, otherMeetingsCountedInADay: 0, id: meeting.id, householdId: meeting.householdId, startedOn: phone, now }),
      ).toEqual({ kind: "refused", reason });
      expect(recordConsent({ meeting: inProgress, members: [alex, sam], phone, now })).toEqual({ kind: "refused", reason });
    }
  });

  it("is simply over for the other phone's Consent once it has ended", () => {
    const over: Meeting = { ...held, status: "uploaded", consent: alexsConsent };

    expect(recordConsent({ meeting: over, members: [alex, sam], phone: samsPhone, now })).toEqual({ kind: "refused", reason: "meeting-not-in-progress" });
  });
});

const alexsConsent: Consent = { givenAt: new Date("2026-11-20T17:01:00Z"), recordingMemberId: alex.id, members: [alex, sam] };
const consented: Meeting = { ...meeting, consent: alexsConsent };
const storedRecording = { sizeBytes: 28_800_000 };

describe("dailyMeetingsWindow", () => {
  it("opens the window a day before now, and closes it at the Meeting asking for a slot", () => {
    const aDayLater = new Date("2026-11-20T17:05:00Z");
    const since = new Date("2026-11-19T17:05:00Z");

    expect(dailyMeetingsWindow(aDayLater)).toEqual({ since });
    expect(dailyMeetingsWindowUpTo(meeting, aDayLater)).toEqual({ since, upTo: meeting.startedAt });
  });
});

describe("startUnscheduledMeeting", () => {
  const start = (input: { readonly inProgress?: Meeting; readonly otherMeetingsCountedInADay: number }) =>
    startUnscheduledMeeting({
      inProgress: input.inProgress,
      otherMeetingsCountedInADay: input.otherMeetingsCountedInADay,
      id: meeting.id,
      householdId: meeting.householdId,
      startedOn: alexsPhone,
      now,
    });

  it("starts a fifth Meeting in a day, and refuses a sixth", () => {
    expect(start({ otherMeetingsCountedInADay: 4 })).toEqual({
      kind: "start",
      meeting: { ...meeting, startedAt: now, startedOn: alexsPhone },
    });
    expect(start({ otherMeetingsCountedInADay: 5 })).toEqual({ kind: "refused", reason: "too-many-meetings-today" });
  });

  it("joins the Meeting in progress whatever the day's count", () => {
    expect(start({ inProgress: meeting, otherMeetingsCountedInADay: 5 })).toEqual({ kind: "join", meeting });
  });
});

describe("endedIfOverdue", () => {
  const threeHoursIn = new Date("2026-11-20T20:00:00Z");
  const justBefore = new Date(threeHoursIn.getTime() - 1);

  it.each([
    { which: "without Consent", started: meeting },
    { which: "with Consent, which it keeps", started: consented },
  ])("ends a Meeting $which three hours after it started, and no sooner", ({ started }) => {
    expect(endedIfOverdue(started, justBefore)).toEqual(started);
    expect(endedIfOverdue(started, threeHoursIn)).toEqual({ ...started, status: "ended" });
  });

  it("ends no Meeting while its upload slot is open, and ends it once the slot closes", () => {
    const uploading: Meeting = { ...consented, uploadSlotUntil: new Date("2026-11-20T20:10:00Z") };

    expect(endedIfOverdue(uploading, new Date("2026-11-20T20:09:59Z"))).toEqual(uploading);
    expect(endedIfOverdue(uploading, new Date("2026-11-20T20:10:00Z")).status).toBe("ended");
  });

  it("ends a Meeting six hours after it started, though its upload slot is open", () => {
    const sixHoursIn = new Date("2026-11-20T23:00:00Z");
    const uploading: Meeting = { ...consented, uploadSlotUntil: new Date("2026-11-20T23:10:00Z") };

    expect(endedIfOverdue(uploading, new Date(sixHoursIn.getTime() - 1))).toEqual(uploading);
    expect(endedIfOverdue(uploading, sixHoursIn)).toEqual({ ...uploading, status: "ended" });
  });

  it.each(["uploaded", "processing", "summarized", "failed"] as const)("leaves a Meeting already %s as it is", (status) => {
    expect(endedIfOverdue({ ...consented, status }, threeHoursIn).status).toBe(status);
  });

  it("exports a Meeting past its three hours as ended", () => {
    expect(toMeetingsExport([meeting], justBefore)).toMatchObject([{ status: "in-progress" }]);
    expect(toMeetingsExport([meeting], threeHoursIn)).toMatchObject([{ status: "ended" }]);
  });
});

describe("decideRecordingDiscard", () => {
  const openSlot: Meeting = { ...consented, uploadSlotUntil: new Date(now.getTime() + 60_000), uploadSlotNumber: 2 };
  const closedByLovekeep: Meeting = { ...consented, uploadSlotNumber: 3, uploadRecordingNumber: 2 };
  const slotsLater: Meeting = { ...openSlot, uploadSlotNumber: 4, uploadRecordingNumber: 1 };

  it.each([
    { which: "whose open slot it names", held: openSlot, named: 2 },
    { which: "that ended meanwhile", held: { ...openSlot, status: "ended" }, named: 2 },
    { which: "no slot was asked for", held: consented, named: 0 },
    { which: "whose slot Lovekeep closed by refusing the recording", held: closedByLovekeep, named: 2 },
    { which: "that has had newer slots for the same recording", held: slotsLater, named: 1 },
  ] as const)("discards the recording of a Meeting $which", ({ held, named }) => {
    expect(decideRecordingDiscard(held, alexsPhone, named)).toEqual({ kind: "discard" });
  });

  it.each([
    { which: "older than the one its slot is for", held: openSlot, named: 1 },
    { which: "older than the one Lovekeep refused", held: closedByLovekeep, named: 1 },
    { which: "named by a later slot than its first", held: slotsLater, named: 4 },
  ])("refuses to discard a recording $which", ({ held, named }) => {
    expect(decideRecordingDiscard(held, alexsPhone, named)).toEqual({ kind: "refused", reason: "upload-slot-changed" });
  });

  it("refuses anyone but the Recording Member, a Meeting without Consent and one Lovekeep has the recording of", () => {
    expect(decideRecordingDiscard(openSlot, samsPhone, 2)).toEqual({ kind: "refused", reason: "not-recording-member" });
    expect(decideRecordingDiscard(meeting, alexsPhone, 0)).toEqual({ kind: "refused", reason: "consent-missing" });
    expect(decideRecordingDiscard({ ...consented, status: "uploaded", uploadSlotNumber: 2 }, alexsPhone, 2)).toEqual({
      kind: "refused",
      reason: "meeting-not-in-progress",
    });
  });
});

describe("a Meeting held on the same Member's other phone", () => {
  const held: Meeting = {
    ...consented,
    startedOn: alexsPhone,
    uploadSlotUntil: new Date(now.getTime() + 60_000),
    uploadSlotNumber: 1,
  };
  const entitlement = { householdMeetings: [held], subscription: "active" } as const;

  it("gives this one no upload slot, takes no confirm from it and lets it discard nothing", () => {
    const refused = { kind: "refused", reason: "not-recording-phone" };

    expect(decideUploadSlot({ meeting: held, phone: alexsTablet, meetingsCountedInADayWithThisOne: 1, ...entitlement, now })).toEqual(refused);
    expect(decideUploadConfirmation({ meeting: held, phone: alexsTablet, stored: { sizeBytes: 1 }, ...entitlement })).toEqual(refused);
    expect(decideRecordingDiscard(held, alexsTablet, 1)).toEqual(refused);
  });

  it("lets a phone that sends no id upload, since it may be the holder, but discard nothing", () => {
    const noId = { memberId: alex.id };

    expect(decideUploadSlot({ meeting: held, phone: noId, meetingsCountedInADayWithThisOne: 1, ...entitlement, now })).toMatchObject({ kind: "issue" });
    expect(decideUploadConfirmation({ meeting: held, phone: noId, stored: { sizeBytes: 1 }, ...entitlement })).toMatchObject({ kind: "mark-uploaded" });
    expect(decideRecordingDiscard(held, noId, 1)).toEqual({ kind: "refused", reason: "not-recording-phone" });
    expect(decideRecordingDiscard({ ...held, startedOn: noId }, noId, 1)).toEqual({ kind: "discard" });
  });
});

describe("decideEnding", () => {
  const slotUntil = new Date(now.getTime() + 60_000);

  it.each([
    { which: "without Consent", started: meeting },
    { which: "with Consent", started: consented },
    { which: "whose upload slot has closed", started: { ...consented, uploadSlotUntil: now } },
  ])("ends a Meeting in progress $which", ({ started }) => {
    expect(decideEnding(started, now)).toEqual({ kind: "end" });
  });

  it("refuses while the upload slot is open, when a recording may be under way", () => {
    expect(decideEnding({ ...consented, uploadSlotUntil: slotUntil }, now)).toEqual({ kind: "refused", reason: "recording-under-way" });
  });

  const heldWithSlotTwoOpen = { ...consented, startedOn: alexsPhone, uploadSlotUntil: slotUntil, uploadSlotNumber: 2 };

  it("ends a Meeting whose open slot its own phone says nobody records into", () => {
    const unusedSlot = slotLeftUnused(heldWithSlotTwoOpen, alexsPhone, 2);

    expect(decideEnding(heldWithSlotTwoOpen, now, unusedSlot)).toEqual({ kind: "end" });
  });

  it.each([
    { said: "about an older slot", from: alexsPhone, slot: 1 },
    { said: "about a slot nobody has opened yet", from: alexsPhone, slot: 3 },
    { said: "about no slot", from: alexsPhone, slot: undefined },
    { said: "by the same Member's other phone", from: alexsTablet, slot: 2 },
    { said: "by a phone that sends no id", from: { memberId: alex.id }, slot: 2 },
    { said: "by the partner's phone", from: samsPhone, slot: 2 },
    { said: "by the partner naming the holder's phone", from: { ...alexsPhone, memberId: sam.id }, slot: 2 },
  ])("still refuses when that is said $said", ({ from, slot }) => {
    const refused = { kind: "refused", reason: "recording-under-way" };

    expect(decideEnding(heldWithSlotTwoOpen, now, slotLeftUnused(heldWithSlotTwoOpen, from, slot))).toEqual(refused);
  });

  it("drops a wrong number even with no slot open, when the Meeting may end anyway, so one too large for the database never reaches it", () => {
    const withNoSlotOpen = { ...consented, startedOn: alexsPhone, uploadSlotNumber: 2 };
    expect(decideEnding(withNoSlotOpen, now)).toEqual({ kind: "end" });

    expect(slotLeftUnused(withNoSlotOpen, alexsPhone, Number.MAX_SAFE_INTEGER)).toBeUndefined();
  });

  it("takes no phone's word for a Meeting stored without a phone id", () => {
    const withoutAnId = { ...heldWithSlotTwoOpen, startedOn: { memberId: alex.id } };

    expect(slotLeftUnused(withoutAnId, alexsPhone, 2)).toBeUndefined();
    expect(slotLeftUnused(withoutAnId, { memberId: alex.id }, 2)).toBeUndefined();
  });

  it("answers a Meeting that has ended as it is", () => {
    expect(decideEnding({ ...consented, status: "ended", uploadSlotUntil: slotUntil }, now)).toEqual({ kind: "answer-as-is" });
  });

  it.each(["uploaded", "processing", "summarized", "failed"] as const)("refuses a Meeting already %s", (status) => {
    expect(decideEnding({ ...consented, status }, now)).toEqual({ kind: "refused", reason: "meeting-not-in-progress" });
  });
});

describe("decideUploadSlot", () => {
  const slotDecisionFor = (overrides: Partial<Parameters<typeof decideUploadSlot>[0]>) =>
    decideUploadSlot({
      meeting: consented,
      phone: alexsPhone,
      meetingsCountedInADayWithThisOne: 1,
      householdMeetings: [consented],
      subscription: "inactive",
      now,
      ...overrides,
    });

  it("issues the Recording Member a slot that lasts fifteen minutes", () => {
    expect(slotDecisionFor({})).toEqual({
      kind: "issue",
      expiresAt: new Date("2026-11-20T17:20:00Z"),
      recordingNumber: 1,
      clearsUploadsUpTo: [],
    });
  });

  it.each([
    { asked: "for a new recording", recording: undefined, held: { uploadSlotNumber: 3, uploadRecordingNumber: 1 }, recordingNumber: 4 },
    { asked: "again for the same recording", recording: 1, held: { uploadSlotNumber: 3, uploadRecordingNumber: 1 }, recordingNumber: 1 },
    { asked: "for a recording begun before Lovekeep kept its number", recording: 1, held: { uploadSlotNumber: 1 }, recordingNumber: 1 },
    { asked: "late for an older recording, leaving the newer one's", recording: 1, held: { uploadSlotNumber: 2, uploadRecordingNumber: 2 }, recordingNumber: 2 },
    { asked: "for a number no slot has had", recording: 9, held: { uploadSlotNumber: 2, uploadRecordingNumber: 2 }, recordingNumber: 3 },
  ])("numbers the recording a slot is for when asked $asked", ({ recording, held, recordingNumber }) => {
    expect(slotDecisionFor({ meeting: { ...consented, ...held }, recording })).toMatchObject({ kind: "issue", recordingNumber });
  });

  const holdingSlotTwo = { ...consented, uploadSlotNumber: 2 };

  it("issues a slot when the request follows the Meeting's newest one", () => {
    expect(slotDecisionFor({ meeting: holdingSlotTwo, after: 2 })).toMatchObject({ kind: "issue" });
    expect(slotDecisionFor({ after: 0 })).toMatchObject({ kind: "issue" });
  });

  it.each([
    { which: "an older slot", after: 1 },
    { which: "no slot, though some have been opened", after: 0 },
    { which: "a slot nobody has opened yet", after: 3 },
    { which: "the largest number a phone can send", after: 2 ** 31 - 1 },
  ])("refuses a request that follows $which", ({ after }) => {
    expect(slotDecisionFor({ meeting: holdingSlotTwo, after })).toEqual({ kind: "refused", reason: "upload-slot-changed" });
  });

  it("tells a phone that isn't the Meeting's nothing about its slots", () => {
    expect(slotDecisionFor({ meeting: { ...holdingSlotTwo, startedOn: alexsPhone }, phone: alexsTablet, after: 1 })).toEqual({
      kind: "refused",
      reason: "not-recording-phone",
    });
    expect(slotDecisionFor({ meeting: holdingSlotTwo, phone: samsPhone, after: 1 })).toEqual({ kind: "refused", reason: "not-recording-member" });
  });

  const alexsWithoutAPhone = { memberId: alex.id };
  const samsConsent = { ...alexsConsent, recordingMemberId: sam.id };
  it.each([
    { which: "the phone's id, when none is stored", held: { startedOn: alexsWithoutAPhone }, phone: alexsPhone, stored: alexsPhone.phoneId },
    { which: "no id, when one is stored", held: { startedOn: alexsPhone }, phone: alexsPhone, stored: undefined },
    { which: "no id, when the phone sends none", held: { startedOn: alexsWithoutAPhone }, phone: alexsWithoutAPhone, stored: undefined },
    { which: "no id, when a slot was opened without one, since a recording may be running", held: { startedOn: alexsWithoutAPhone, uploadSlotNumber: 1 }, phone: alexsPhone, stored: undefined },
    { which: "no id, when its starter isn't stored", held: {}, phone: alexsPhone, stored: undefined },
    { which: "no id, when the partner started it", held: { startedOn: alexsWithoutAPhone, consent: samsConsent }, phone: samsPhone, stored: undefined },
  ])("gives the Meeting $which", ({ held, phone, stored }) => {
    const decision = slotDecisionFor({ meeting: { ...consented, ...held }, phone });

    expect(decision.kind === "issue" ? decision.startersPhoneId : decision).toBe(stored);
  });

  it("issues a Meeting's partner no slot, so their phone can't take a Meeting that has no phone stored", () => {
    expect(slotDecisionFor({ meeting: { ...consented, startedOn: alexsWithoutAPhone }, phone: samsPhone })).toEqual({
      kind: "refused",
      reason: "not-recording-member",
    });
  });

  it("issues a slot for a Meeting that ended with Consent, however long ago", () => {
    const ended: Meeting = { ...consented, status: "ended" };

    expect(slotDecisionFor({ meeting: ended, now: new Date("2027-11-20T17:05:00Z") })).toMatchObject({ kind: "issue" });
    expect(slotDecisionFor({ meeting: { ...meeting, status: "ended" } })).toEqual({ kind: "refused", reason: "consent-missing" });
  });

  it("clears the uploads of other Meetings, up to their last slot, unless they had one within the last day", () => {
    const withSlot = (digit: number, status: Meeting["status"], slotUntil: string): Meeting => ({
      ...consented,
      id: MeetingId.parse(`8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5${digit}`),
      status,
      uploadSlotUntil: new Date(slotUntil),
      uploadSlotNumber: digit,
    });
    const late = withSlot(1, "ended", "2026-11-19T17:05:01Z");
    const lapsed = withSlot(2, "ended", "2026-11-19T17:05:00Z");
    const uploaded = withSlot(3, "uploaded", "2026-11-20T17:10:00Z");
    const requesting: Meeting = { ...consented, uploadSlotUntil: now };
    const householdMeetings = [late, lapsed, uploaded, requesting];

    expect(slotDecisionFor({ meeting: requesting, householdMeetings, subscription: "active" })).toMatchObject({
      clearsUploadsUpTo: [
        { meetingId: lapsed.id, slotNumber: 2 },
        { meetingId: uploaded.id, slotNumber: 3 },
      ],
    });
  });

  it("refuses a slot without Consent", () => {
    expect(slotDecisionFor({ meeting })).toEqual({ kind: "refused", reason: "consent-missing" });
  });

  it("refuses a slot to any Member but the Recording Member", () => {
    expect(slotDecisionFor({ phone: samsPhone })).toEqual({ kind: "refused", reason: "not-recording-member" });
  });

  it("refuses a slot once the Household has more than five Meetings with Consent in a day", () => {
    expect(slotDecisionFor({ meetingsCountedInADayWithThisOne: 5 })).toMatchObject({ kind: "issue" });
    expect(slotDecisionFor({ meetingsCountedInADayWithThisOne: 6 })).toEqual({
      kind: "refused",
      reason: "too-many-meetings-today",
    });
  });

  it("refuses a slot without an Entitlement once an earlier Meeting is summarized", () => {
    const summarized: Meeting = { ...meeting, id: MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), status: "summarized" };

    expect(slotDecisionFor({ householdMeetings: [summarized, consented] })).toEqual({
      kind: "refused",
      reason: "no-entitlement",
    });
    expect(slotDecisionFor({ householdMeetings: [summarized, consented], subscription: "active" })).toMatchObject({
      kind: "issue",
    });
  });

  it.each([
    { refusal: "consent-missing", overrides: { meeting } },
    { refusal: "not-recording-member", overrides: { phone: samsPhone } },
    { refusal: "meeting-not-in-progress", overrides: { meeting: { ...consented, status: "uploaded" } } },
    { refusal: "too-many-meetings-today", overrides: { meetingsCountedInADayWithThisOne: 6 } },
  ] as const)("refuses $refusal ahead of a missing Entitlement", ({ refusal, overrides }) => {
    const summarized: Meeting = { ...meeting, id: MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), status: "summarized" };

    expect(slotDecisionFor({ householdMeetings: [summarized, consented], ...overrides })).toEqual({
      kind: "refused",
      reason: refusal,
    });
  });

  it("refuses a slot for a Meeting that's already uploaded", () => {
    expect(slotDecisionFor({ meeting: { ...consented, status: "uploaded" } })).toEqual({
      kind: "refused",
      reason: "meeting-not-in-progress",
    });
  });
});

describe("afterProcessing", () => {
  const processing: Meeting = { ...meeting, status: "processing", failureReason: "transcription-failed" };

  it("ends a Meeting summarized with no failure reason left from an earlier run", () => {
    expect(afterProcessing(processing, { status: "summarized" })).toEqual({ ...meeting, status: "summarized" });
    expect(afterProcessing(processing, { status: "summarized" })).not.toHaveProperty("failureReason");
  });

  it("ends a Meeting failed with the reason it failed for", () => {
    expect(afterProcessing(processing, { status: "failed", reason: "analysis-failed" })).toEqual({
      ...meeting,
      status: "failed",
      failureReason: "analysis-failed",
    });
  });
});

describe("decideRetry", () => {
  const retryAlone = (meeting: Meeting) =>
    decideRetry({ meeting, householdMeetings: [meeting], subscription: "inactive" });

  const failed = (failureReason: ProcessingFailureReason): Meeting => ({
    ...consented,
    status: "failed",
    uploadSlotNumber: 2,
    failureReason,
  });

  it.each(["transcription-unavailable", "transcription-failed", "analysis-failed"] as const)(
    "puts a Meeting that failed with %s back to uploaded, with no reason, and enqueues its processing",
    (reason) => {
      expect(retryAlone(failed(reason))).toEqual({
        kind: "retry",
        retried: { ...consented, status: "uploaded", uploadSlotNumber: 2 },
        barredBy: ["uploaded", "processing", "summarized"],
        jobsToEnqueue: [processMeetingJob(consented.householdId, consented.id)],
      });
    },
  );

  it.each(["audio-missing", "audio-empty", "audio-too-large"] as const)(
    "refuses a Meeting that failed with %s, as its audio is gone",
    (reason) => {
      expect(retryAlone(failed(reason))).toEqual({ kind: "refused", reason: "audio-gone" });
    },
  );

  it("refuses a Meeting processing has been attempted for as many times as it may be", () => {
    const attemptedEnough: Meeting = { ...failed("transcription-failed"), processingAttempts: MAX_PROCESSING_ATTEMPTS };

    expect(retryAlone(attemptedEnough)).toEqual({ kind: "refused", reason: "too-many-attempts" });
    expect(retryAlone({ ...attemptedEnough, processingAttempts: MAX_PROCESSING_ATTEMPTS - 1 })).toMatchObject({
      kind: "retry",
    });
  });

  it.each(["uploaded", "processing"] as const)("answers a Meeting already %s as it is, enqueueing nothing", (status) => {
    expect(retryAlone({ ...consented, status })).toEqual({ kind: "answer-as-is" });
  });

  it.each(["in-progress", "summarized"] as const)("refuses a Meeting %s", (status) => {
    expect(retryAlone({ ...consented, status })).toEqual({ kind: "refused", reason: "meeting-not-failed" });
  });

  it("refuses a Household with no subscription once another of its Meetings spent the free one", () => {
    const failedMeeting = failed("transcription-failed");
    const summarizedMeeting: Meeting = { ...consented, id: MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), status: "summarized" };
    const householdMeetings = [failedMeeting, summarizedMeeting];

    expect(decideRetry({ meeting: failedMeeting, householdMeetings, subscription: "inactive" })).toEqual({
      kind: "refused",
      reason: "no-entitlement",
    });
    expect(decideRetry({ meeting: failedMeeting, householdMeetings, subscription: "active" })).toMatchObject({
      kind: "retry",
    });
  });
});

describe("decideRetry, for a Household with no subscription whose free Meeting is spent", () => {
  const spentTheFreeMeeting: Meeting = {
    ...consented,
    id: MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
    status: "summarized",
  };
  const retryWithoutEntitlement = (meeting: Meeting) =>
    decideRetry({ meeting, householdMeetings: [meeting, spentTheFreeMeeting], subscription: "inactive" });
  const failedAs = (failureReason: ProcessingFailureReason): Meeting => ({
    ...consented,
    status: "failed",
    uploadSlotNumber: 2,
    failureReason,
  });

  it.each([
    { refusal: "audio-gone", meeting: failedAs("audio-missing") },
    {
      refusal: "too-many-attempts",
      meeting: { ...failedAs("transcription-failed"), processingAttempts: MAX_PROCESSING_ATTEMPTS },
    },
    { refusal: "meeting-not-failed", meeting: { ...consented, status: "summarized" } },
  ] as const)("refuses $refusal ahead of a missing Entitlement", ({ refusal, meeting }) => {
    expect(retryWithoutEntitlement(meeting)).toEqual({ kind: "refused", reason: refusal });
  });
});

describe("decideRetryAfterConflict", () => {
  const failedAgain: Meeting = {
    ...consented,
    status: "failed",
    uploadSlotNumber: 2,
    failureReason: "analysis-failed",
    processingAttempts: 2,
  };
  const afterConflict = (meeting: Meeting) =>
    decideRetryAfterConflict({ meeting, householdMeetings: [meeting], subscription: "inactive" });

  it("answers a Meeting the other retry left failed again as it is, for the Member to retry", () => {
    expect(afterConflict(failedAgain)).toEqual({ kind: "answer-as-is" });
  });

  it("answers a Meeting the other retry left uploaded as it is", () => {
    expect(afterConflict({ ...failedAgain, status: "uploaded" })).toEqual({ kind: "answer-as-is" });
  });

  it("passes on a refusal the reloaded Meeting earns", () => {
    expect(afterConflict({ ...failedAgain, processingAttempts: MAX_PROCESSING_ATTEMPTS })).toEqual({
      kind: "refused",
      reason: "too-many-attempts",
    });
  });
});

describe("retried", () => {
  it("puts a failed Meeting back to uploaded, keeping its audio's slot and dropping its reason", () => {
    const failed: Meeting = { ...consented, status: "failed", uploadSlotNumber: 2, failureReason: "analysis-failed" };

    expect(retried(failed)).toEqual({ ...consented, status: "uploaded", uploadSlotNumber: 2 });
  });
});

describe("decideUploadConfirmation", () => {
  const confirmationFor = (
    input: Pick<Parameters<typeof decideUploadConfirmation>[0], "meeting" | "phone" | "stored"> &
      Partial<Parameters<typeof decideUploadConfirmation>[0]>,
  ) => decideUploadConfirmation({ householdMeetings: [input.meeting], subscription: "inactive", ...input });
  const withSlot: Meeting = { ...consented, uploadSlotUntil: now, uploadSlotNumber: 2 };

  it("takes only the first recording confirmed without a subscription, and discards the next", () => {
    const summarized: Meeting = { ...meeting, id: MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), status: "summarized" };
    const next = { meeting: consented, phone: alexsPhone, stored: storedRecording, householdMeetings: [summarized, consented] };

    expect(confirmationFor(next)).toEqual({ kind: "discard-unentitled" });
    expect(confirmationFor({ ...next, meeting: { ...consented, status: "uploaded" } })).toMatchObject({ kind: "already-uploaded" });
    expect(confirmationFor({ ...next, meeting: withSlot, subscription: "active" })).toMatchObject({ kind: "mark-uploaded", barredBy: [] });
  });

  it("marks the Meeting uploaded once its audio is stored", () => {
    expect(confirmationFor({ meeting: withSlot, phone: alexsPhone, stored: storedRecording })).toEqual({
      kind: "mark-uploaded",
      uploaded: { ...consented, status: "uploaded", uploadSlotNumber: 2 },
      barredBy: ["uploaded", "processing", "summarized"],
      jobsToEnqueue: [processMeetingJob(consented.householdId, consented.id)],
    });
  });

  it("marks a Meeting that ended with Consent uploaded once its late recording is stored", () => {
    const ended: Meeting = { ...withSlot, status: "ended" };

    expect(confirmationFor({ meeting: ended, phone: alexsPhone, stored: storedRecording })).toMatchObject({
      kind: "mark-uploaded",
      uploaded: { status: "uploaded", uploadSlotNumber: 2 },
      jobsToEnqueue: [processMeetingJob(consented.householdId, consented.id)],
    });
  });

  it("discards audio longer than three hours at 128 kbps, with a quarter for headroom", () => {
    const decide = (sizeBytes: number) =>
      confirmationFor({ meeting: withSlot, phone: alexsPhone, stored: { ...storedRecording, sizeBytes } });

    expect(decide(216_000_000)).toMatchObject({ kind: "mark-uploaded" });
    expect(decide(216_000_001)).toEqual({ kind: "discard-too-large" });
  });

  it("refuses stored audio once the slot it was uploaded through is closed", () => {
    expect(confirmationFor({ meeting: consented, phone: alexsPhone, stored: storedRecording })).toEqual({
      kind: "refused",
      reason: "audio-not-uploaded",
    });
  });

  it("refuses while the audio isn't stored", () => {
    expect(confirmationFor({ meeting: withSlot, phone: alexsPhone, stored: undefined })).toEqual({
      kind: "refused",
      reason: "audio-not-uploaded",
    });
  });

  it("refuses empty audio as not uploaded", () => {
    expect(
      confirmationFor({ meeting: withSlot, phone: alexsPhone, stored: { ...storedRecording, sizeBytes: 0 } }),
    ).toEqual({ kind: "refused", reason: "audio-not-uploaded" });
  });

  it("answers a Meeting already uploaded as it is", () => {
    expect(
      confirmationFor({ meeting: { ...consented, status: "uploaded" }, phone: alexsPhone, stored: storedRecording }),
    ).toEqual({
      kind: "already-uploaded",
      jobsToEnqueue: [processMeetingJob(consented.householdId, consented.id)],
    });
  });

  it.each(["processing", "summarized", "failed"] as const)(
    "answers a Meeting already %s as it is, enqueueing nothing",
    (status) => {
      expect(
        confirmationFor({ meeting: { ...consented, status }, phone: alexsPhone, stored: storedRecording }),
      ).toEqual({ kind: "already-uploaded", jobsToEnqueue: [] });
    },
  );

  it("refuses without Consent, even with audio stored", () => {
    expect(confirmationFor({ meeting, phone: alexsPhone, stored: storedRecording })).toEqual({
      kind: "refused",
      reason: "consent-missing",
    });
  });

  it("refuses any Member but the Recording Member", () => {
    expect(confirmationFor({ meeting: consented, phone: samsPhone, stored: storedRecording })).toEqual({
      kind: "refused",
      reason: "not-recording-member",
    });
  });
});

describe("decideConfirmationAfterConflict", () => {
  it("refuses a Meeting still awaiting its recording without an Entitlement", () => {
    const summarized: Meeting = { ...meeting, id: MeetingId.parse("8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), status: "summarized" };
    const conflicted = { meeting: { ...consented, uploadSlotUntil: now }, phone: alexsPhone, householdMeetings: [summarized, consented] };

    expect(decideConfirmationAfterConflict({ ...conflicted, subscription: "inactive" })).toEqual({ kind: "refused", reason: "no-entitlement" });
  });
});

describe("toMeetingView", () => {
  it("shows a Meeting without Consent as having none", () => {
    expect(toMeetingView(meeting).consent).toBeNull();
  });

  it("shows a failed Meeting's reason, and none for any other", () => {
    expect(toMeetingView({ ...meeting, status: "failed", failureReason: "analysis-failed" }).failureReason).toBe(
      "analysis-failed",
    );
    expect(toMeetingView(meeting).failureReason).toBeNull();
  });

  it("shows the Consent given, with its time", () => {
    const consent: Consent = { givenAt: now, recordingMemberId: alex.id, members: [alex, sam] };

    expect(toMeetingView({ ...meeting, consent }).consent).toEqual({
      givenAt: "2026-11-20T17:05:00.000Z",
      recordingMemberId: alex.id,
      members: [alex, sam],
    });
  });
});

describe("pastMeetingsQuery", () => {
  it("asks for one more than a page of Meetings past recording, before the given start", () => {
    const before = new Date("2026-11-20T17:00:00.000Z");

    expect(pastMeetingsQuery(before)).toEqual({
      statuses: ["uploaded", "processing", "summarized", "failed"],
      before,
      limit: PAST_MEETINGS_PAGE_SIZE + 1,
    });
  });

  it("starts from the newest when given no start", () => {
    expect(pastMeetingsQuery(undefined)).not.toHaveProperty("before");
  });
});

describe("pastMeetingsPage", () => {
  const startedDaysBefore = (days: number): Meeting => ({
    ...meeting,
    id: MeetingId.parse(`7a1b2c3d-4e5f-4a6b-8c7d-${String(days).padStart(12, "0")}`),
    status: "summarized",
    startedAt: new Date(Date.UTC(2026, 10, 30 - days, 17)),
  });
  const newestFirst = (count: number) => Array.from({ length: count }, (_, days) => startedDaysBefore(days));

  it("shows a page of Meetings in the order found, each with its status, and no next page when that's all", () => {
    const page = pastMeetingsPage(newestFirst(PAST_MEETINGS_PAGE_SIZE));

    expect(page.meetings.map(({ startedAt }) => startedAt).slice(0, 2)).toEqual([
      "2026-11-30T17:00:00.000Z",
      "2026-11-29T17:00:00.000Z",
    ]);
    expect(page.meetings).toHaveLength(PAST_MEETINGS_PAGE_SIZE);
    expect(page.meetings[0]?.status).toBe("summarized");
    expect(page.nextBefore).toBeNull();
  });

  it("holds back the extra Meeting found, and starts the next page before the last one shown", () => {
    const page = pastMeetingsPage(newestFirst(PAST_MEETINGS_PAGE_SIZE + 1));

    expect(page.meetings).toHaveLength(PAST_MEETINGS_PAGE_SIZE);
    expect(page.nextBefore).toBe(page.meetings.at(-1)?.startedAt);
  });

  it("shows an empty page when there are none", () => {
    expect(pastMeetingsPage([])).toEqual({ meetings: [], nextBefore: null });
  });
});

describe("decideProcessingReclaim", () => {
  const job = processMeetingJob(meeting.householdId, meeting.id);
  const startedAt = new Date(now.getTime() - UNCLAIMED_UPLOAD_RECLAIMED_AFTER_MS);
  const uploadedLongAgo: Meeting = { ...consented, status: "uploaded", startedAt };

  it("re-enqueues a Meeting uploaded long enough ago that its job must be lost", () => {
    expect(decideProcessingReclaim([uploadedLongAgo], now)).toEqual([job]);
  });

  it("leaves a Meeting uploaded more recently to the job its confirm enqueued", () => {
    const recently = new Date(startedAt.getTime() + 1);

    expect(decideProcessingReclaim([{ ...uploadedLongAgo, startedAt: recently }], now)).toEqual([]);
  });

  it("re-enqueues a Meeting processing past its lease, and leaves one within it", () => {
    const processing = (processingLeaseUntil: Date): Meeting => ({ ...consented, status: "processing", processingLeaseUntil });

    expect(decideProcessingReclaim([processing(now)], now)).toEqual([job]);
    expect(decideProcessingReclaim([processing(new Date(now.getTime() + PROCESSING_LEASE_MS))], now)).toEqual([]);
  });

  it("re-enqueues a Meeting left processing with no lease", () => {
    expect(decideProcessingReclaim([{ ...consented, status: "processing" }], now)).toEqual([job]);
  });

  it.each(["in-progress", "summarized", "failed"] as const)("leaves a Meeting %s", (status) => {
    expect(decideProcessingReclaim([{ ...uploadedLongAgo, status }], now)).toEqual([]);
  });
});

describe("decideAudioSweep", () => {
  const stillHere = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");
  const gone = HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a");
  const alsoGone = HouseholdId.parse("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d");

  it("tells the Households that are gone from those still here", () => {
    expect(decideAudioSweep([stillHere, gone, alsoGone], [stillHere])).toEqual({ kind: "sweep", gone: [gone, alsoGone], existing: [stillHere] });
  });

  it("sweeps a gone Household listed alone", () => {
    expect(decideAudioSweep([gone], [])).toEqual({ kind: "sweep", gone: [gone], existing: [] });
  });

  it("refuses when two or more Households hold audio and every one is gone", () => {
    expect(decideAudioSweep([gone, alsoGone], [])).toEqual({ kind: "refused", reason: "every-household-gone" });
  });

  it("sweeps nothing when no Household holds audio", () => {
    expect(decideAudioSweep([], [])).toEqual({ kind: "sweep", gone: [], existing: [] });
  });
});

describe("decideGoneHouseholdsAudio", () => {
  const sweptAt = new Date("2026-11-22T03:30:00Z");
  const aDayAndAMinuteAgo = new Date("2026-11-21T03:29:00Z");
  const anHourAgo = new Date("2026-11-22T02:30:00Z");

  it.each([
    { decision: "delete", which: "uploads abandoned for a day", holdsKeptAudio: false, lastWrittenAt: aDayAndAMinuteAgo },
    { decision: "leave-for-later", which: "uploads written in the last 24 hours", holdsKeptAudio: false, lastWrittenAt: anHourAgo },
    { decision: "leave-kept", which: "kept audio, however old", holdsKeptAudio: true, lastWrittenAt: aDayAndAMinuteAgo },
  ])("decides $decision for $which", ({ decision, holdsKeptAudio, lastWrittenAt }) => {
    expect(decideGoneHouseholdsAudio({ holdsKeptAudio, lastWrittenAt, audio: [], unreadable: 0 }, sweptAt)).toBe(decision);
  });
});

describe("decideUnusedAudio", () => {
  const sweptAt = new Date("2026-11-22T03:30:00Z");
  const overADayAgo = new Date("2026-11-21T03:29:00Z");
  const withinTheDay = new Date("2026-11-21T03:31:00Z");
  const consent: Consent = { givenAt: now, recordingMemberId: alex.id, members: [alex, sam] };
  const atSlotTwo: Meeting = { ...meeting, status: "ended", consent, uploadSlotNumber: 2, uploadRecordingNumber: 1 };
  const earlierCopy = { meetingId: meeting.id, slotNumber: 1, isKept: true };
  const upload = { meetingId: meeting.id, slotNumber: 2, isKept: false };
  const accepted = { meetingId: meeting.id, slotNumber: 2, isKept: true };
  const failed = (failureReason: ProcessingFailureReason): Partial<Meeting> => ({ status: "failed", failureReason });

  const slot = { householdId: meeting.householdId, meetingId: meeting.id, slotNumber: 2 };

  it("decides nothing to delete for a Meeting that isn't stored", () => {
    expect(decideUnusedAudio(undefined, [accepted], sweptAt)).toEqual({ kind: "meeting-not-stored" });
  });

  it.each<{ which: string; changes: Partial<Meeting> }>([
    { which: "ended and awaiting its recording", changes: {} },
    { which: "in progress", changes: { status: "in-progress" } },
  ])("leaves the audio of a Meeting $which that had a slot in the last day", ({ changes }) => {
    expect(decideUnusedAudio({ ...atSlotTwo, ...changes, uploadSlotUntil: withinTheDay }, [earlierCopy, upload], sweptAt)).toEqual({ kind: "none" });
  });

  it.each<{ which: string; changes: Partial<Meeting> }>([
    { which: "ended and awaiting its recording", changes: {} },
    { which: "in progress", changes: { status: "in-progress" } },
  ])("closes the slot before deleting audio it holds, for a Meeting $which that had none open in the last day", ({ changes }) => {
    const expired = { ...atSlotTwo, ...changes, uploadSlotUntil: overADayAgo };

    expect(decideUnusedAudio(expired, [upload], sweptAt)).toEqual({
      kind: "close-slot",
      meeting: expired,
      nextSlot: { until: undefined, recordingNumber: 1 },
    });
  });

  it("closes the slot of audio stored before slots had numbers", () => {
    const { uploadSlotNumber: _number, uploadRecordingNumber: _recording, ...beforeNumbers } = atSlotTwo;

    expect(decideUnusedAudio(beforeNumbers, [{ ...accepted, slotNumber: 0 }], sweptAt)).toEqual({
      kind: "close-slot",
      meeting: beforeNumbers,
      nextSlot: { until: undefined, recordingNumber: 0 },
    });
  });

  it.each<{ which: string; uploadSlotUntil?: Date }>([
    { which: "was closed" },
    { which: "ran out over a day ago", uploadSlotUntil: overADayAgo },
  ])("deletes only the earlier slots' audio when a Meeting's slot $which and holds none", (row) => {
    const { which: _which, ...changes } = row;

    expect(decideUnusedAudio({ ...atSlotTwo, ...changes }, [earlierCopy], sweptAt)).toEqual({ kind: "delete-earlier", slot });
  });

  const { consent: _consent, ...withoutConsent } = atSlotTwo;

  it.each<{ which: string; over: Meeting }>([
    { which: "a discarded recording", over: { ...atSlotTwo, recordingDiscarded: true } },
    { which: "a Meeting that ended without Consent", over: withoutConsent },
    { which: "a summarized Meeting", over: { ...atSlotTwo, status: "summarized" } },
    { which: "a Meeting whose audio wasn't fit to keep", over: { ...atSlotTwo, ...failed("audio-too-large") } },
  ])("deletes all the audio of $which", ({ over }) => {
    expect(decideUnusedAudio(over, [accepted], sweptAt)).toEqual({ kind: "delete-all", slot });
  });

  const needingItsAudio: readonly { which: string; changes: Partial<Meeting> }[] = [
    { which: "uploaded", changes: { status: "uploaded" } },
    { which: "processing", changes: { status: "processing" } },
    { which: "failed, which may be tried again", changes: failed("analysis-failed") },
    { which: "failed after its last attempt", changes: failed("too-many-attempts") },
    { which: "failed for no stored reason", changes: { status: "failed" } },
  ];

  it.each(needingItsAudio)("leaves the accepted audio of a Meeting $which", ({ changes }) => {
    expect(decideUnusedAudio({ ...atSlotTwo, ...changes }, [accepted], sweptAt)).toEqual({ kind: "none" });
  });

  it.each(needingItsAudio)("deletes what's beside the accepted audio of a Meeting $which", ({ changes }) => {
    const beside = { kind: "delete-beside-accepted", slot };

    expect(decideUnusedAudio({ ...atSlotTwo, ...changes }, [accepted, earlierCopy], sweptAt)).toEqual(beside);
    expect(decideUnusedAudio({ ...atSlotTwo, ...changes }, [accepted, upload], sweptAt)).toEqual(beside);
  });
});
