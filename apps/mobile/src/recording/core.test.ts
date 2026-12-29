import { err, MAX_AUDIO_BYTES, MeetingId, MemberId, ok, type MeetingView, type UploadSlotView } from "@lovekeep/shared";
import {
  afterConfirm,
  afterPut,
  afterSlot,
  afterUploadEnded,
  asksForASlotAgain,
  beforeUpload,
  canRecordAgainAfter,
  mayStartAgainAfter,
  mayBeSentAgain,
  noticeToneOf,
  discardOnceAsked,
  discardOnceLooked,
  discardProblemMessage,
  discardsRecording,
  elapsedClock,
  endAfterLook,
  endOnceNotToEnd,
  finishedMessage,
  heldDiscardQuestion,
  isNotToEnd,
  recorderOpening,
  recordingFateAfter,
  recordingStartAfterSlot,
  slotUrlIsSafe,
  tellsLovekeepOf,
  uploadEndMessage,
  withStep,
  type HeldDiscard,
  type RecordingFate,
  type UploadEnd,
} from "./core";

const slot: UploadSlotView = {
  slotNumber: 1,
  url: "https://audio.example/meeting?slot=1",
  method: "PUT",
  headers: { "x-ms-blob-type": "BlockBlob" },
  expiresAt: "2026-11-21T15:15:00.000Z",
};

const uploaded: MeetingView = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  status: "uploaded",
  startedAt: "2026-11-21T15:00:00.000Z",
  consent: null,
  failureReason: null,
};

const alex = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const sam = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
const consentedFor = (recordingMemberId: MemberId): MeetingView => ({
  ...uploaded,
  status: "in-progress",
  consent: {
    givenAt: "2026-11-21T15:01:00.000Z",
    recordingMemberId,
    members: [
      { id: alex, name: "Alex" },
      { id: sam, name: "Sam" },
    ],
  },
});

const recordingOf = (sizeBytes: number) => ({ uri: "file:///recording.m4a", sizeBytes });

describe("beforeUpload", () => {
  it("asks for a slot for a recording that has audio within the limit", () => {
    expect(beforeUpload(recordingOf(MAX_AUDIO_BYTES))).toEqual({ kind: "request-slot", attempt: 1 });
  });

  it("uploads nothing for an empty recording", () => {
    expect(beforeUpload(recordingOf(0))).toEqual({ kind: "done", end: { kind: "nothing-recorded" } });
  });

  it("uploads nothing the API would refuse as too large", () => {
    expect(beforeUpload(recordingOf(MAX_AUDIO_BYTES + 1))).toEqual({ kind: "done", end: { kind: "too-large" } });
  });
});

describe("afterSlot", () => {
  it("puts the audio through the slot", () => {
    expect(afterSlot(ok(slot), 2)).toEqual({ kind: "put", slot, attempt: 2 });
  });

  it.each([
    ["consent-missing", "consent-needed"],
    ["not-recording-member", "on-partners-phone"],
    ["not-recording-phone", "on-your-other-phone"],
    ["too-many-meetings-today", "too-many-meetings-today"],
    ["no-entitlement", "no-entitlement"],
    ["meeting-not-found", "meeting-not-found"],
    ["unreachable", "unreachable"],
    ["upload-slot-changed", "not-taken"],
  ] as const)("ends a refused slot's %s as %s", (error, kind) => {
    expect(afterSlot(err(error), 1)).toEqual({ kind: "done", end: { kind } });
  });

  it("confirms a Meeting that is no longer in progress, since an earlier try may have stored its audio", () => {
    expect(afterSlot(err("meeting-not-in-progress"), 1)).toEqual({ kind: "confirm", attempt: 1, sent: false });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(afterSlot(err(error), 1)).toEqual({ kind: "session-ended" });
  });
});

describe("afterPut", () => {
  it("confirms stored audio", () => {
    expect(afterPut("stored", 1)).toEqual({ kind: "confirm", attempt: 1, sent: true });
  });

  it("asks for a fresh slot once when Blob Storage refuses the first, as an expired one", () => {
    expect(afterPut("slot-refused", 1)).toEqual({ kind: "request-slot", attempt: 2 });
    expect(afterPut("slot-refused", 2)).toEqual({ kind: "done", end: { kind: "not-taken" } });
  });

  it("stops when the storage can't be reached", () => {
    expect(afterPut("unreachable", 1)).toEqual({ kind: "done", end: { kind: "unreachable" } });
  });
});

describe("afterConfirm", () => {
  it("tells a recording Lovekeep had without this one being sent from one it just took", () => {
    expect(afterConfirm(ok(uploaded), { attempt: 1, sent: false })).toEqual({ kind: "done", end: { kind: "had-already" } });
  });

  it.each([true, false])("keeps the recording when Lovekeep's own is unusable, whether or not this one was sent: %s", (sent) => {
    const endAfter = (failureReason: MeetingView["failureReason"]) => afterConfirm(ok({ ...uploaded, status: "failed", failureReason }), { attempt: 1, sent });

    expect(endAfter("analysis-failed")).toMatchObject({ end: { kind: sent ? "uploaded" : "had-already" } });
    for (const reason of ["audio-missing", "audio-empty", "audio-too-large"] as const) {
      expect(endAfter(reason)).toEqual({ kind: "done", end: { kind: "recording-unusable" } });
    }
  });

  it("ends with the uploaded Meeting", () => {
    expect(afterConfirm(ok(uploaded), { attempt: 1, sent: true })).toEqual({ kind: "done", end: { kind: "uploaded", meeting: uploaded } });
  });

  it.each([
    ["audio-too-large", "too-large"],
    ["audio-not-uploaded", "not-taken"],
    ["no-entitlement", "no-entitlement"],
    ["consent-missing", "consent-needed"],
    ["meeting-not-found", "meeting-not-found"],
  ] as const)("ends a refused confirm's %s as %s", (error, kind) => {
    expect(afterConfirm(err(error), { attempt: 2, sent: true })).toEqual({ kind: "done", end: { kind } });
  });

  it("sends the audio once more when Lovekeep no longer has it, since a newer slot took its place", () => {
    expect(afterConfirm(err("audio-not-uploaded"), { attempt: 1, sent: true })).toEqual({ kind: "request-slot", attempt: 2 });
  });
});

describe("withStep", () => {
  it("follows the newest slot the recording was given, through every later step", () => {
    const given = withStep({ step: { kind: "request-slot", attempt: 1 }, slotToFollow: 0 }, { kind: "put", slot, attempt: 1 });
    const failed = withStep(given, { kind: "done", end: { kind: "unreachable" } });

    expect([given.slotToFollow, failed.slotToFollow]).toEqual([slot.slotNumber, slot.slotNumber]);
  });
});

describe("asksForASlotAgain", () => {
  it("asks again when another request opened a slot first, at most five times in all", () => {
    expect([1, 4, 5].map((asked) => asksForASlotAgain(err("upload-slot-changed"), asked))).toEqual([true, true, false]);
  });

  it("asks no more once it has a slot or another refusal", () => {
    expect([ok(slot), err("unreachable"), err("no-entitlement")].map((answer) => asksForASlotAgain(answer, 1))).toEqual([false, false, false]);
  });
});

describe("recordingStartAfterSlot", () => {
  it("lets recording start once the API would take the audio", () => {
    expect(recordingStartAfterSlot(ok(slot))).toEqual({ kind: "may-record", slotNumber: 1 });
  });

  it("refuses to start without Consent, or for a sixth Meeting in a day", () => {
    expect(recordingStartAfterSlot(err("consent-missing"))).toEqual({
      kind: "refused",
      end: { kind: "consent-needed" },
    });
    expect(recordingStartAfterSlot(err("too-many-meetings-today"))).toEqual({
      kind: "refused",
      end: { kind: "too-many-meetings-today" },
    });
  });

  it("refuses to start for a Meeting that is already uploaded", () => {
    expect(recordingStartAfterSlot(err("meeting-not-in-progress"))).toEqual({
      kind: "refused",
      end: { kind: "already-uploaded" },
    });
  });

  it.each([
    ["not-recording-member", "on-partners-phone"],
    ["not-recording-phone", "on-your-other-phone"],
    ["no-entitlement", "no-entitlement"],
    ["meeting-not-found", "meeting-not-found"],
    ["unreachable", "unreachable"],
    ["upload-slot-changed", "not-taken"],
  ] as const)("refuses to start on %s, ending as %s", (error, kind) => {
    expect(recordingStartAfterSlot(err(error))).toEqual({ kind: "refused", end: { kind } });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves a lost session to the session on %s", (error) => {
    expect(recordingStartAfterSlot(err(error))).toEqual({ kind: "session-ended" });
  });
});

describe("a Meeting whose recording was discarded", () => {
  const discarded = { ok: false, error: "recording-discarded" } as const;

  it("is over for a recording that starts or uploads after that", () => {
    const over = { kind: "done", end: { kind: "meeting-over" } };
    expect([afterSlot(discarded, 1), afterConfirm(discarded, { attempt: 1, sent: true })]).toEqual([over, over]);
    expect(recordingStartAfterSlot(discarded)).toEqual({ kind: "refused", end: { kind: "meeting-over" } });
    expect(uploadEndMessage({ kind: "meeting-over" })).toBe("consent.meetingNotInProgress");
  });
});

describe("discardsRecording", () => {
  it.each([
    "unreachable",
    "not-taken",
    "no-entitlement",
    "too-many-meetings-today",
    "consent-needed",
    "on-partners-phone",
    "on-your-other-phone",
    "meeting-not-found",
    "meeting-over",
    "recording-unusable",
    "too-large",
  ] as const)("keeps on the phone a recording Lovekeep doesn't have, after %s", (kind) => {
    expect(discardsRecording({ kind })).toBe(false);
  });

  it.each([
    { kind: "uploaded", meeting: uploaded },
    { kind: "already-uploaded" },
    { kind: "had-already" },
    { kind: "nothing-recorded" },
    { kind: "session-ended" },
  ] as const)("removes it from the phone after $kind", (outcome) => {
    expect(discardsRecording(outcome)).toBe(true);
  });
});

describe("discarding a recording this phone keeps", () => {
  const { consent } = consentedFor(alex);
  const going = (heldOn?: MeetingView["heldOn"]) => ok({ ...uploaded, status: "in-progress" as const, consent, heldOn });
  const failedAs = (failureReason: MeetingView["failureReason"]) => ok({ ...uploaded, consent, status: "failed" as const, failureReason });
  const unreachable = { kind: "unreachable" } as const;
  const refusedBefore = { kind: "unreachable", refusedBefore: true } as const;
  const tooLarge = { kind: "too-large" } as const;
  const onOtherPhone = { kind: "on-your-other-phone" } as const;
  const stillGoing = { kind: "refuse", problem: "meeting-still-going" };
  const asks = (discard: HeldDiscard) => ({ kind: "ask", discard });

  it.each([unreachable, refusedBefore, tooLarge, onOtherPhone, { kind: "no-entitlement" }] as const)("looks at the Meeting first after %j", (end) => {
    expect(discardOnceAsked(end)).toEqual({ kind: "look-at-the-meeting" });
  });

  it.each(["meeting-not-found", "meeting-over", "recording-unusable"] as const)("asks at once after %s, with no Meeting left to end", (kind) => {
    expect(discardOnceAsked({ kind })).toEqual(asks("from-this-phone-only"));
  });

  it.each([unreachable, tooLarge])("ends the Meeting after %j only when no other phone holds it", (end) => {
    expect(discardOnceLooked(end, going({ kind: "this-phone" }))).toEqual(asks("ends-the-meeting"));
    expect(discardOnceLooked(end, going({ kind: "your-other-phone" }))).toEqual(stillGoing);
    expect(discardOnceLooked(end, going({ kind: "partners-phone", name: "Sam" }))).toEqual(stillGoing);
  });

  it.each([refusedBefore, onOtherPhone])("waits after %j until the Meeting is over", (end) => {
    expect(discardOnceLooked(end, going({ kind: "this-phone" }))).toEqual(stillGoing);
    expect(discardOnceLooked(end, ok({ ...uploaded, consent, status: "ended" }))).toEqual(asks("from-this-phone-only"));
    expect(discardOnceLooked(end, err("meeting-not-found"))).toEqual(asks("from-this-phone-only"));
  });

  it.each([unreachable, tooLarge])("still tells Lovekeep after %j once a Meeting this phone may end is over, unless its recording was unusable", (end) => {
    expect(discardOnceLooked(end, ok({ ...uploaded, consent, status: "ended" }))).toEqual(asks("after-the-meeting"));
    expect(discardOnceLooked(end, failedAs("analysis-failed"))).toEqual(asks("after-the-meeting"));
    expect(discardOnceLooked(end, failedAs("audio-missing"))).toEqual(asks("from-this-phone-only"));
    expect(discardOnceLooked(end, failedAs("audio-empty"))).toEqual(asks("from-this-phone-only"));
  });

  describe.each(["unreachable", "too-large", "not-taken", "no-entitlement", "too-many-meetings-today"] as const)("after %s", (kind) => {
    it.each([
      ["another phone holding the Meeting", going({ kind: "your-other-phone" })],
      ["a missing Consent", ok({ ...uploaded, status: "in-progress" as const, consent: null })],
      ["a missing Consent once the Meeting is over", ok({ ...uploaded, status: "ended" as const, consent: null })],
    ])("remembers a look that found %s, so a failed one afterwards discards nothing", (_, looked) => {
      const end = endAfterLook({ kind }, looked);

      expect(end).toEqual({ kind, refusedBefore: true });
      expect(discardOnceLooked(end, err("unreachable"))).toEqual({ kind: "refuse", problem: "cannot-tell" });
      expect(finishedMessage({ end, held: recordingOf(1) })).toBe(finishedMessage({ end: { kind }, held: recordingOf(1) }));
    });

    it("learns nothing from a look that failed, or found the Meeting on this phone", () => {
      expect(endAfterLook({ kind }, err("unreachable"))).toEqual({ kind });
      expect(endAfterLook({ kind }, going({ kind: "this-phone" }))).toEqual({ kind });
    });
  });

  it("leaves a Meeting without Consent alone, and lets the recording go once it's over", () => {
    expect(discardOnceLooked(tooLarge, ok({ ...uploaded, consent: null, status: "in-progress" }))).toEqual(stillGoing);
    expect(discardOnceLooked(tooLarge, ok({ ...uploaded, consent: null, status: "ended" }))).toEqual(asks("from-this-phone-only"));
  });

  it("goes ahead with Lovekeep out of reach unless another phone was known to hold the Meeting", () => {
    expect(discardOnceLooked(unreachable, err("unreachable"))).toEqual(asks("ends-the-meeting"));
    expect(discardOnceLooked(refusedBefore, err("unreachable"))).toEqual({ kind: "refuse", problem: "cannot-tell" });
  });

  it("tells Lovekeep, and says the Meeting ends, only when this phone may end it", () => {
    const discards = ["ends-the-meeting", "after-the-meeting", "from-this-phone-only"] as const;

    expect(discards.map(tellsLovekeepOf)).toEqual([true, true, false]);
    expect(discards.map(heldDiscardQuestion)).toEqual(["record.discardQuestion", "record.discardOverQuestion", "record.discardOverQuestion"]);
    expect((["meeting-still-going", "cannot-tell"] as const).map(discardProblemMessage)).toEqual(["record.discardOnceOver", "common.unreachable"]);
  });
});

describe("finishedMessage", () => {
  it("speaks of the recording while this phone holds one, and of the Meeting otherwise", () => {
    const held = recordingOf(1);
    const kinds = ["meeting-not-found", "meeting-over", "too-large"] as const;

    expect(kinds.map((kind) => finishedMessage({ end: { kind }, held }))).toEqual(["record.meetingNotFound", "record.anotherWasDiscarded", "record.tooLarge"]);
    expect(kinds.map((kind) => finishedMessage({ end: { kind } }))).toEqual(["consent.meetingNotFound", "consent.meetingNotInProgress", "record.tooLarge"]);
  });
});

describe("mayBeSentAgain", () => {
  it("offers another try except for a recording Lovekeep could never take", () => {
    expect((["too-large", "meeting-over", "recording-unusable", "meeting-not-found", "on-your-other-phone", "too-many-meetings-today"] as const).map((kind) => mayBeSentAgain({ kind }))).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
  });
});

describe("every upload end", () => {
  type MeetingAfter = "may-be-this-phones-to-end" | "not-this-phones-to-end" | "over";
  const ends: readonly [UploadEnd, RecordingFate, boolean, MeetingAfter][] = [
    [{ kind: "uploaded", meeting: uploaded }, "with-lovekeep", false, "over"],
    [{ kind: "already-uploaded" }, "with-lovekeep", false, "over"],
    [{ kind: "had-already" }, "with-lovekeep", false, "over"],
    [{ kind: "nothing-recorded" }, "nothing-recorded", false, "over"],
    [{ kind: "too-large" }, "held", false, "may-be-this-phones-to-end"],
    [{ kind: "consent-needed" }, "held", true, "not-this-phones-to-end"],
    [{ kind: "on-partners-phone" }, "held", true, "not-this-phones-to-end"],
    [{ kind: "on-your-other-phone" }, "held", true, "not-this-phones-to-end"],
    [{ kind: "too-many-meetings-today" }, "held", true, "may-be-this-phones-to-end"],
    [{ kind: "no-entitlement" }, "held", true, "may-be-this-phones-to-end"],
    [{ kind: "meeting-not-found" }, "held", false, "over"],
    [{ kind: "meeting-over" }, "held", false, "over"],
    [{ kind: "recording-unusable" }, "held", false, "over"],
    [{ kind: "not-taken" }, "held", true, "may-be-this-phones-to-end"],
    [{ kind: "unreachable" }, "held", true, "may-be-this-phones-to-end"],
  ];

  it.each(ends)("%o leaves the recording %s, may be sent again: %s, and the Meeting %s", (end, fate, sentAgain, after) => {
    expect(recordingFateAfter(end)).toBe(fate);
    expect(mayBeSentAgain(end)).toBe(sentAgain);
    expect(isNotToEnd(end)).toBe(after === "not-this-phones-to-end");
    expect(endOnceNotToEnd(end)).toEqual(after === "may-be-this-phones-to-end" ? { ...end, refusedBefore: true } : end);
  });

  it("throws the recording away when the session ended", () => {
    expect(recordingFateAfter({ kind: "session-ended" })).toBe("thrown-away");
  });

  it("leaves a Meeting refused before not this phone's to end, and an over Meeting over", () => {
    const refusedBefore = { kind: "unreachable", refusedBefore: true } as const;
    const overRefusedBefore = { kind: "meeting-over", refusedBefore: true } as const;

    expect(isNotToEnd(refusedBefore)).toBe(true);
    expect([isNotToEnd(overRefusedBefore), endOnceNotToEnd(overRefusedBefore)]).toEqual([false, overRefusedBefore]);
  });
});

describe("afterUploadEnded", () => {
  const held = { householdHeld: true, endedMeanwhile: false };
  const thrownAway = { kind: "remove", fate: "thrown-away" };

  it("keeps a recording that can still go up while its session is held, and removes it once that has ended", () => {
    expect(afterUploadEnded({ kind: "unreachable" }, held)).toEqual({ kind: "keep", end: { kind: "unreachable" } });
    expect(afterUploadEnded({ kind: "unreachable" }, { ...held, householdHeld: false })).toEqual(thrownAway);
    expect(afterUploadEnded({ kind: "unreachable" }, { ...held, endedMeanwhile: true })).toEqual(thrownAway);
  });

  it("removes one Lovekeep has, or whose session ended the upload", () => {
    expect(afterUploadEnded({ kind: "uploaded", meeting: uploaded }, held)).toEqual({ kind: "remove", fate: "with-lovekeep" });
    expect(afterUploadEnded({ kind: "session-ended" }, held)).toEqual(thrownAway);
  });
});

describe("slotUrlIsSafe", () => {
  it("sends a recording only over https, or over http to a development build's own backend", () => {
    expect(slotUrlIsSafe("https://lovekeepaudio.blob.core.windows.net/a?sig=s", { development: false })).toBe(true);
    expect(slotUrlIsSafe("http://192.168.1.20:3000/fake-audio-uploads/a?slot=1", { development: false })).toBe(false);
    expect(slotUrlIsSafe("http://192.168.1.20:3000/fake-audio-uploads/a?slot=1", { development: true })).toBe(true);
    expect(slotUrlIsSafe("ftp://lovekeepaudio.example/a", { development: true })).toBe(false);
  });
});

describe("recorderOpening", () => {
  it("offers recording on the Recording Member's phone once Consent is given", () => {
    expect(recorderOpening(ok(consentedFor(alex)), alex)).toEqual({ kind: "ready", recordingMember: "Alex" });
  });

  it("asks for Consent first, on a Meeting without it or one whose Consent names another phone", () => {
    expect(recorderOpening(ok({ ...uploaded, status: "in-progress" }), alex)).toEqual({ kind: "needs-consent" });
    expect(recorderOpening(ok(consentedFor(sam)), alex)).toEqual({ kind: "needs-consent" });
  });

  it("offers neither recording nor Consent on a Meeting that has ended", () => {
    expect(recorderOpening(ok({ ...consentedFor(alex), status: "ended" }), alex)).toEqual({ kind: "ended" });
    expect(recorderOpening(ok({ ...uploaded, status: "ended" }), alex)).toEqual({ kind: "ended" });
  });

  it.each(["uploaded", "processing", "summarized", "failed"] as const)("says a Meeting %s is uploaded", (status) => {
    expect(recorderOpening(ok({ ...consentedFor(alex), status }), alex)).toEqual({ kind: "uploaded" });
  });

  it("tells a Meeting that can't be found or reached, and leaves a lost session to the session", () => {
    expect(recorderOpening(err("meeting-not-found"), alex)).toEqual({ kind: "meeting-not-found" });
    expect(recorderOpening(err("unreachable"), alex)).toEqual({ kind: "unreachable" });
    expect(recorderOpening(err("signed-out"), alex)).toBeUndefined();
  });
});

describe("what follows an upload", () => {
  it("says the Meeting is uploaded, whether this upload or an earlier one did it", () => {
    expect(uploadEndMessage({ kind: "uploaded", meeting: uploaded })).toBe("record.uploaded");
    expect(uploadEndMessage({ kind: "already-uploaded" })).toBe("record.uploaded");
  });

  it.each([
    ["had-already", "record.hadAlready"],
    ["recording-unusable", "record.recordingUnusable"],
    ["nothing-recorded", "record.nothingRecorded"],
    ["too-large", "record.tooLarge"],
    ["consent-needed", "record.consentNeeded"],
    ["on-partners-phone", "record.onPartnersPhone"],
    ["on-your-other-phone", "record.onYourOtherPhone"],
    ["not-taken", "record.notTaken"],
    ["too-many-meetings-today", "record.tooManyMeetingsToday"],
    ["no-entitlement", "record.noEntitlement"],
    ["meeting-not-found", "consent.meetingNotFound"],
    ["unreachable", "common.unreachable"],
  ] as const)("ends a %s upload with %s", (kind, message) => {
    expect(uploadEndMessage({ kind })).toBe(message);
  });

  it("offers recording again after an empty recording, and the upload again when storage can't be reached", () => {
    expect(canRecordAgainAfter({ kind: "nothing-recorded" })).toBe(true);
    expect(mayStartAgainAfter({ kind: "unreachable" })).toBe(true);
    expect(mayStartAgainAfter({ kind: "too-many-meetings-today" })).toBe(false);
  });

  it.each([
    ["uploaded", "info"],
    ["already-uploaded", "error"],
    ["had-already", "info"],
    ["recording-unusable", "error"],
    ["unreachable", "error"],
    ["consent-needed", "error"],
  ] as const)("tells a %s upload as %s", (kind, tone) => {
    expect(noticeToneOf({ kind })).toBe(tone);
  });
});

describe("elapsedClock", () => {
  it("shows minutes and seconds, and hours once there are any", () => {
    expect(elapsedClock(0)).toBe("00:00");
    expect(elapsedClock(65_999)).toBe("01:05");
    expect(elapsedClock(3_723_000)).toBe("1:02:03");
  });
});
