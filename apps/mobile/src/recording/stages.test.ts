import { MeetingId, type MeetingView, err, ok } from "@lovekeep/shared";
import {
  afterBackHomePressed,
  afterStartChecked,
  afterStartOnceLeft,
  recorderHoldsSomething,
  leavingTheRecorder,
  loadsAgainOnReturn,
  looksAtTheMeeting,
  recordedMsAt,
  afterCaptureChecked,
  afterStopFailed,
  afterStopped,
  stageAfterDiscardAsked,
  stageAfterDiscardTold,
  stageAfterHeldDiscardAsked,
  stageAfterMeetingLookedAt,
  stageAfterPaused,
  stageAfterResumed,
  stageAfterSafeAnswer,
  stageAfterOpeningLoaded,
  stageAfterRecorderFailed,
  stageAfterRecorderStarted,
  stageAfterReturn,
  stageOnArrival,
  stageOnceKeptChanges,
  stageOnStartPressed,
  stageWhileOpeningWaits,
  stageWhileStartWaits,
  leftBehindIn,
  losesARecording,
  slotNobodyRecordsInto,
  stageAfterUpload,
  swipeMayLeave,
  type RecorderStage,
} from "./stages";

const recording = { uri: "file:///cache/ExpoAudio/recording-1.m4a", sizeBytes: 48_000 };
const uploaded: MeetingView = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  status: "uploaded",
  startedAt: "2026-11-21T15:00:00.000Z",
  consent: null,
  failureReason: null,
};

const capture = { kind: "running", recordedMs: 0, since: new Date("2026-11-21T15:00:00.000Z") } as const;

describe("leftBehindIn", () => {
  it.each([
    { underWay: { upload: true, stop: true, discard: true, start: true }, leftBehind: "upload" },
    { underWay: { upload: false, stop: true, discard: true, start: true }, leftBehind: "stop" },
    { underWay: { upload: false, stop: false, discard: true, start: true }, leftBehind: "discard" },
    { underWay: { upload: false, stop: false, discard: false, start: true }, leftBehind: "start" },
    { underWay: { upload: false, stop: false, discard: false, start: false }, leftBehind: undefined },
  ] as const)("names what holds a recording before a start that may itself be waiting for it: $leftBehind", ({ underWay, leftBehind }) => {
    expect(leftBehindIn((kind) => underWay[kind])).toBe(leftBehind);
  });
});

describe("losesARecording", () => {
  it.each(["upload", "stop"] as const)("counts a recording lost while its %s is under way", (leftBehind) => {
    expect(losesARecording(leftBehind)).toBe(true);
  });

  it.each(["discard", "start"] as const)("counts nothing lost over a %s under way", (leftBehind) => {
    expect(losesARecording(leftBehind)).toBe(false);
  });

  it("counts nothing lost when nothing is left behind", () => {
    expect(losesARecording(undefined)).toBe(false);
  });
});

describe("slotNobodyRecordsInto", () => {
  const onHoldingPhone = { uploadSlotNumber: 2 };

  it("names the Meeting's slot when this phone has no unsettled recording and nothing is under way", () => {
    expect(slotNobodyRecordsInto(onHoldingPhone, { unsettledRecording: false, leftBehind: undefined })).toBe(2);
  });

  it.each([
    { which: "a recording running, or kept until it can be sent", unsettledRecording: true, leftBehind: undefined },
    { which: "an upload under way", unsettledRecording: false, leftBehind: "upload" },
    { which: "a recorder stopping", unsettledRecording: false, leftBehind: "stop" },
    { which: "a Start under way", unsettledRecording: false, leftBehind: "start" },
  ] as const)("names none with $which", ({ unsettledRecording, leftBehind }) => {
    expect(slotNobodyRecordsInto(onHoldingPhone, { unsettledRecording, leftBehind })).toBeUndefined();
  });

  it("names none on a phone Lovekeep tells no slot number", () => {
    expect(slotNobodyRecordsInto({}, { unsettledRecording: false, leftBehind: undefined })).toBeUndefined();
  });
});

describe("waiting for what was left behind", () => {
  it.each(["upload", "stop", "discard", "start"] as const)("offers no Start on arrival, and goes home unasked: %s", (leftBehind) => {
    const stage = stageOnArrival(leftBehind);

    expect(stage).toEqual({ kind: "waiting", waitsFor: leftBehind });
    expect(afterBackHomePressed(stage)).toEqual({ kind: "go-home" });
  });

  it("opens, or starts, at once with nothing left behind", () => {
    expect(stageOnArrival(undefined)).toEqual({ kind: "opening" });
    expect(stageOnStartPressed(undefined)).toEqual({ kind: "starting" });
  });

  it("follows what is under way on the screen that waits, and changes no other stage", () => {
    const recordingNow = { kind: "recording", capture } as const;

    expect(stageWhileOpeningWaits(stageOnArrival("stop"), "upload")).toEqual(stageOnArrival("upload"));
    expect(stageWhileStartWaits(stageOnStartPressed("stop"), "upload")).toEqual(stageOnStartPressed("upload"));
    expect(stageWhileOpeningWaits(stageOnStartPressed(undefined), "start")).toEqual({ kind: "starting" });
    expect(stageWhileOpeningWaits(recordingNow, "stop")).toBe(recordingNow);
    expect(stageWhileStartWaits(recordingNow, "stop")).toBe(recordingNow);
  });
});

describe("stageAfterOpeningLoaded", () => {
  const mayRecord = { kind: "ready", recordingMember: "Alex" } as const;
  const unreachableEnd = { kind: "unreachable" } as const;

  it("is ready to record once the Meeting may be recorded, and otherwise says why not", () => {
    expect(stageAfterOpeningLoaded({ kind: "opening" }, mayRecord)).toEqual({ kind: "ready" });
    expect(stageAfterOpeningLoaded({ kind: "ready" }, { kind: "needs-consent" })).toEqual({
      kind: "opened",
      opening: { kind: "needs-consent" },
    });
  });

  it.each<RecorderStage>([
    { kind: "starting" },
    { kind: "recording", capture },
    { kind: "confirming-discard", capture },
    { kind: "stopping", capture },
    { kind: "uploading", recording },
    { kind: "confirming-leave-during-upload", recording },
    { kind: "finished", end: unreachableEnd, held: recording },
    { kind: "confirming-held-discard", end: unreachableEnd, held: recording, discard: "ends-the-meeting" },
  ])("never takes the controls away while $kind, however late the Meeting loads", (stage) => {
    expect(stageAfterOpeningLoaded(stage, mayRecord)).toBe(stage);
    expect(stageAfterOpeningLoaded(stage, { kind: "unreachable" })).toBe(stage);
  });
});

describe("stageAfterReturn", () => {
  const mayRecord = { kind: "ready", recordingMember: "Alex" } as const;
  const uploadedMeanwhile = { kind: "uploaded" } as const;
  const microphoneDenied = { kind: "ready", notice: "record.microphoneDenied" } as const;

  it("shows the Meeting as it is now, keeping what a Meeting still ready to record says", () => {
    expect(stageAfterReturn(microphoneDenied, uploadedMeanwhile)).toEqual({ kind: "opened", opening: uploadedMeanwhile });
    expect(stageAfterReturn({ kind: "opened", opening: { kind: "needs-consent" } }, mayRecord)).toEqual({ kind: "ready" });
    expect(stageAfterReturn(microphoneDenied, mayRecord)).toBe(microphoneDenied);
  });

  it("changes nothing when Lovekeep can't be reached", () => {
    expect(stageAfterReturn({ kind: "ready" }, { kind: "unreachable" })).toEqual({ kind: "ready" });
  });

  it.each<RecorderStage>([
    { kind: "starting" },
    { kind: "recording", capture },
    { kind: "confirming-discard", capture },
    { kind: "stopping", capture },
    { kind: "uploading", recording },
    { kind: "confirming-leave-during-upload", recording },
    { kind: "finished", end: { kind: "too-large" } },
    { kind: "confirming-held-discard", end: { kind: "unreachable" }, held: recording, discard: "ends-the-meeting" },
  ])("leaves $kind as it is, and doesn't load for it", (stage) => {
    expect(loadsAgainOnReturn(stage)).toBe(false);
    expect(stageAfterReturn(stage, uploadedMeanwhile)).toBe(stage);
  });
});

describe("afterStartChecked", () => {
  it("starts the recorder once the API would take the audio", () => {
    expect(afterStartChecked({ kind: "may-record", slotNumber: 1 })).toEqual({ kind: "start-recorder", slotNumber: 1 });
  });

  it("stays ready to try again when Lovekeep can't be reached, and ends on any other refusal", () => {
    expect(afterStartChecked({ kind: "refused", end: { kind: "unreachable" } })).toEqual({
      kind: "show",
      stage: { kind: "ready", notice: "common.unreachable" },
    });
    expect(afterStartChecked({ kind: "refused", end: { kind: "consent-needed" } })).toEqual({
      kind: "show",
      stage: { kind: "finished", end: { kind: "consent-needed" } },
    });
  });

  it("leaves a lost session to the session", () => {
    expect(afterStartChecked({ kind: "session-ended" })).toEqual({ kind: "session-ended" });
  });
});

describe("stageAfterRecorderFailed", () => {
  it("says whether the microphone was refused or the phone couldn't record", () => {
    expect(stageAfterRecorderFailed("microphone-denied")).toEqual({ kind: "ready", notice: "record.microphoneDenied" });
    expect(stageAfterRecorderFailed("unavailable")).toEqual({ kind: "ready", notice: "record.cantRecord" });
  });
});

describe("stageAfterRecorderStarted", () => {
  const now = new Date("2026-11-21T15:00:00.000Z");

  it("records from now once the recorder starts", () => {
    expect(stageAfterRecorderStarted({ ok: true, value: undefined }, now)).toEqual({
      kind: "recording",
      capture: { kind: "running", recordedMs: 0, since: now },
    });
  });

  it("goes back to ready, saying why, when the recorder can't start", () => {
    expect(stageAfterRecorderStarted({ ok: false, error: "microphone-denied" }, now)).toEqual({
      kind: "ready",
      notice: "record.microphoneDenied",
    });
  });
});

describe("recordedMsAt", () => {
  const since = new Date("2026-11-21T15:00:00.000Z");

  it("counts the time since the recording last ran on top of what it recorded before", () => {
    expect(recordedMsAt({ kind: "running", recordedMs: 5_000, since }, new Date("2026-11-21T15:01:00.000Z"))).toBe(
      65_000,
    );
  });

  it("stands still while paused", () => {
    expect(recordedMsAt({ kind: "paused", recordedMs: 5_000, by: "system" }, new Date("2026-11-21T16:00:00.000Z"))).toBe(
      5_000,
    );
  });
});

describe("afterCaptureChecked", () => {
  const since = new Date("2026-11-21T15:00:00.000Z");
  const now = new Date("2026-11-21T15:01:00.000Z");
  const running = { kind: "recording", capture: { kind: "running", recordedMs: 5_000, since } } as const;
  const pausedBySystem = { kind: "recording", capture: { kind: "paused", recordedMs: 65_000, by: "system" } } as const;
  const shown = (stage: RecorderStage) => ({ kind: "show", stage });

  it("shows the recording as paused by the phone once the microphone stops capturing, keeping the time recorded", () => {
    expect(afterCaptureChecked(running, false, now)).toEqual(shown(pausedBySystem));
  });

  it("runs again from now once the phone gives the microphone back", () => {
    expect(afterCaptureChecked(pausedBySystem, true, now)).toEqual(
      shown({ kind: "recording", capture: { kind: "running", recordedMs: 65_000, since: now } }),
    );
  });

  it("is unchanged while the microphone stays as the stage shows it", () => {
    expect(afterCaptureChecked(running, true, now)).toEqual(shown(running));
    expect(afterCaptureChecked(pausedBySystem, false, now)).toEqual(shown(pausedBySystem));
  });

  it("is unchanged when the recorder can't say whether it's capturing", () => {
    expect(afterCaptureChecked(running, undefined, now)).toEqual(shown(running));
    expect(afterCaptureChecked(pausedBySystem, undefined, now)).toEqual(shown(pausedBySystem));
  });

  it("keeps a recording the Member paused paused, whatever the microphone does", () => {
    const pausedByMember = { kind: "recording", capture: { kind: "paused", recordedMs: 5_000, by: "member" } } as const;

    expect(afterCaptureChecked(pausedByMember, true, now)).toEqual(shown(pausedByMember));
  });

  it("leaves every stage but recording alone", () => {
    const stopping = { kind: "stopping", capture: running.capture } as const;

    expect(afterCaptureChecked(stopping, false, now)).toEqual(shown(stopping));
    expect(afterCaptureChecked({ kind: "ready" }, true, now)).toEqual(shown({ kind: "ready" }));
  });

  describe("at the longest Meeting, three hours recorded", () => {
    const threeHoursMs = 3 * 60 * 60 * 1000;
    const longRunning = { kind: "running", recordedMs: threeHoursMs - 60_000, since } as const;

    it("stops and uploads a recording that has run that long", () => {
      expect(afterCaptureChecked({ kind: "recording", capture: longRunning }, true, now)).toEqual({
        kind: "stop-and-upload",
        capture: longRunning,
      });
    });

    it("stops and uploads one the phone paused there too", () => {
      expect(afterCaptureChecked({ kind: "recording", capture: longRunning }, false, now)).toEqual({
        kind: "stop-and-upload",
        capture: { kind: "paused", recordedMs: threeHoursMs, by: "system" },
      });
    });

    it("keeps recording a second short of it", () => {
      const justShort = { kind: "recording", capture: { ...longRunning, recordedMs: threeHoursMs - 61_000 } } as const;

      expect(afterCaptureChecked(justShort, true, now)).toEqual(shown(justShort));
    });
  });
});

const done = { ok: true, value: undefined } as const;
const refused = { ok: false, error: "unavailable" } as const;

describe("stageAfterPaused", () => {
  const since = new Date("2026-11-21T15:00:00.000Z");
  const now = new Date("2026-11-21T15:01:00.000Z");
  const running = { kind: "recording", capture: { kind: "running", recordedMs: 5_000, since } } as const;

  it("pauses a running recording once the recorder has, keeping the time recorded", () => {
    expect(stageAfterPaused(running, done, now)).toEqual({
      kind: "recording",
      capture: { kind: "paused", recordedMs: 65_000, by: "member" },
    });
  });

  it("takes over a pause the phone made, so the recording waits for the Member", () => {
    expect(
      stageAfterPaused({ kind: "recording", capture: { kind: "paused", recordedMs: 5_000, by: "system" } }, done, now),
    ).toEqual({ kind: "recording", capture: { kind: "paused", recordedMs: 5_000, by: "member" } });
  });

  it("is unchanged when the recorder couldn't pause", () => {
    expect(stageAfterPaused(running, refused, now)).toBe(running);
  });

  it("leaves a recording that's being stopped alone", () => {
    const stopping = { kind: "stopping", capture: running.capture } as const;

    expect(stageAfterPaused(stopping, done, now)).toBe(stopping);
  });
});

describe("stageAfterResumed", () => {
  const now = new Date("2026-11-21T15:01:00.000Z");

  it.each(["member", "system"] as const)("runs a recording paused by the %s again from now", (by) => {
    expect(
      stageAfterResumed({ kind: "recording", capture: { kind: "paused", recordedMs: 5_000, by } }, done, now),
    ).toEqual({
      kind: "recording",
      capture: { kind: "running", recordedMs: 5_000, since: now },
    });
  });

  it("stays paused when the recorder couldn't resume", () => {
    const paused = { kind: "recording", capture: { kind: "paused", recordedMs: 5_000, by: "member" } } as const;

    expect(stageAfterResumed(paused, refused, now)).toBe(paused);
  });

  it("leaves a recording that's being stopped alone", () => {
    const stopping = { kind: "stopping", capture: { kind: "paused", recordedMs: 0, by: "member" } } as const;

    expect(stageAfterResumed(stopping, done, now)).toBe(stopping);
  });
});

describe("stageAfterDiscardTold", () => {
  const discarded = { kind: "discarded" } as const;

  it.each([
    ["unreachable", "record.discardedOffline", "record.goneFromPhone"],
    ["signed-out", "record.discardedOffline", "record.goneFromPhone"],
    ["upload-slot-changed", "record.discardedButOpen", "record.goneFromPhone"],
    ["consent-missing", "record.discardedButOpen", "record.goneFromPhone"],
    ["not-recording-member", "record.discardedButOpen", "record.goneFromPhone"],
    ["not-recording-phone", "record.discardedButOpen", "record.goneFromPhone"],
    ["meeting-not-in-progress", "record.lovekeepHadIt", "record.lovekeepHadIt"],
    ["meeting-not-found", "record.discarded", "record.discarded"],
    ["household-not-set-up", "record.discarded", "record.discarded"],
  ] as const)("after %s, shows %s, or %s when the Meeting was already over", (error, news, newsOnceOver) => {
    const answer = err(error);

    expect(stageAfterDiscardTold(discarded, { answer, discard: "ends-the-meeting" })).toEqual({ kind: "discarded", news });
    expect(stageAfterDiscardTold(discarded, { answer, discard: "after-the-meeting" })).toEqual({ kind: "discarded", news: newsOnceOver });
  });

  it("says the Meeting may still be open when Lovekeep was never told, or that it's gone from the phone once over", () => {
    expect(stageAfterDiscardTold(discarded, { answer: undefined, discard: "ends-the-meeting" })).toEqual({ kind: "discarded", news: "record.discardedButOpen" });
    expect(stageAfterDiscardTold(discarded, { answer: undefined, discard: "after-the-meeting" })).toEqual({ kind: "discarded", news: "record.goneFromPhone" });
  });

  it("says the recording is gone once Lovekeep took a discard after the Meeting", () => {
    expect(stageAfterDiscardTold(discarded, { answer: ok(uploaded), discard: "after-the-meeting" })).toEqual({ kind: "discarded", news: "record.discarded" });
  });

  it("says the Meeting is over once Lovekeep ended it, and changes no other stage", () => {
    const told = { answer: ok(uploaded), discard: "ends-the-meeting" } as const;

    expect(stageAfterDiscardTold(discarded, told)).toEqual({ kind: "discarded", news: "record.discarded" });
    expect(stageAfterDiscardTold({ kind: "ready" }, told)).toEqual({ kind: "ready" });
  });
});

describe("stageAfterDiscardAsked", () => {
  it("asks before throwing a recording away, recording on meanwhile", () => {
    expect(stageAfterDiscardAsked({ kind: "recording", capture })).toEqual({ kind: "confirming-discard", capture });
  });

  it("leaves a recording that's being stopped alone", () => {
    const stopping = { kind: "stopping", capture } as const;

    expect(stageAfterDiscardAsked(stopping)).toBe(stopping);
  });
});

describe("a capture check while the discard question shows", () => {
  const since = new Date("2026-11-21T15:00:00.000Z");
  const now = new Date("2026-11-21T15:01:00.000Z");

  it("shows the phone's pause, which Keep recording carries back to the recording", () => {
    const checked = afterCaptureChecked(
      { kind: "confirming-discard", capture: { kind: "running", recordedMs: 5_000, since } },
      false,
      now,
    );

    expect(checked).toEqual({
      kind: "show",
      stage: { kind: "confirming-discard", capture: { kind: "paused", recordedMs: 65_000, by: "system" } },
    });
    expect(checked.kind === "show" && stageAfterSafeAnswer(checked.stage)).toEqual({
      kind: "recording",
      capture: { kind: "paused", recordedMs: 65_000, by: "system" },
    });
  });

  it("stops and uploads at the longest Meeting", () => {
    const capture = { kind: "running", recordedMs: 3 * 60 * 60 * 1000, since: now } as const;

    expect(afterCaptureChecked({ kind: "confirming-discard", capture }, true, now)).toEqual({
      kind: "stop-and-upload",
      capture,
    });
  });
});

describe("stageAfterSafeAnswer", () => {
  it("goes back to the recording as it was", () => {
    expect(stageAfterSafeAnswer({ kind: "confirming-discard", capture })).toEqual({ kind: "recording", capture });
  });

  it("leaves every other stage alone", () => {
    expect(stageAfterSafeAnswer({ kind: "ready" })).toEqual({ kind: "ready" });
  });
});

describe("stageAfterUpload", () => {
  it("holds the recording until Lovekeep has it", () => {
    expect(stageAfterUpload({ kind: "unreachable" }, recording)).toEqual({
      kind: "finished",
      end: { kind: "unreachable" },
      held: recording,
    });
    expect(stageAfterUpload({ kind: "no-entitlement" }, recording)).toEqual({
      kind: "finished",
      end: { kind: "no-entitlement" },
      held: recording,
    });
    expect(stageAfterUpload({ kind: "uploaded", meeting: uploaded }, recording)).toEqual({
      kind: "finished",
      end: { kind: "uploaded", meeting: uploaded },
    });
    expect(stageAfterUpload({ kind: "too-large" }, recording)).toEqual({ kind: "finished", end: { kind: "too-large" }, held: recording });
  });

  it("offers recording again after an empty recording, and leaves a lost session to the session", () => {
    expect(stageAfterUpload({ kind: "nothing-recorded" }, recording)).toEqual({
      kind: "ready",
      notice: "record.nothingRecorded",
    });
    expect(stageAfterUpload({ kind: "session-ended" }, recording)).toBeUndefined();
  });
});

describe("a recording held after an upload that couldn't reach storage", () => {
  const end = { kind: "unreachable" } as const;
  const held = { kind: "finished", end, held: recording } as const;

  const looking = { ...held, looking: true } as const;
  const heldForAnother = { ...held, end: { kind: "unreachable", refusedBefore: true } } as const;
  const timedOut = err("unreachable");
  const heldElsewhere = ok({ ...uploaded, status: "in-progress" as const, heldOn: { kind: "your-other-phone" as const } });

  it("looks at the Meeting before it's discarded, then asks, and is held again once kept", () => {
    expect(stageAfterHeldDiscardAsked(held)).toEqual(looking);
    expect(looksAtTheMeeting(looking)).toBe(true);

    const asked = stageAfterMeetingLookedAt(looking, timedOut);

    expect(asked).toEqual({ kind: "confirming-held-discard", end, held: recording, discard: "ends-the-meeting" });
    expect(stageAfterSafeAnswer(asked)).toEqual(held);
  });

  it("asks at once when the last upload already said the Meeting is gone", () => {
    const gone = { ...held, end: { kind: "meeting-over" } } as const;
    const asked = stageAfterHeldDiscardAsked(gone);

    expect(asked).toEqual({ ...gone, kind: "confirming-held-discard", discard: "from-this-phone-only" });
    expect(looksAtTheMeeting(asked)).toBe(false);
  });

  it("has nothing to look at or ask about once nothing is held", () => {
    const nothingHeld = { kind: "finished", end: { kind: "too-large" } } as const;

    expect(stageAfterHeldDiscardAsked(nothingHeld)).toBe(nothingHeld);
    expect(stageAfterMeetingLookedAt(nothingHeld, timedOut)).toBe(nothingHeld);
  });

  it("stays held, saying why, when it may not be discarded yet, and changes nothing while its upload runs again", () => {
    const uploading = { kind: "uploading", recording } as const;

    expect(stageAfterMeetingLookedAt(looking, heldElsewhere)).toEqual({ ...heldForAnother, discardProblem: "meeting-still-going" });
    expect(stageAfterMeetingLookedAt(uploading, heldElsewhere)).toBe(uploading);
    expect(stageAfterHeldDiscardAsked(uploading)).toBe(uploading);
  });

  it("judges a look that timed out by a refusal that came while it ran", () => {
    const refusedMeanwhile = { ...held, end: { kind: "on-your-other-phone" } } as const;

    expect(stageAfterMeetingLookedAt(refusedMeanwhile, timedOut)).toEqual({ ...refusedMeanwhile, discardProblem: "cannot-tell" });
  });

  it("remembers that the Meeting isn't this phone's to end after Keep it, too", () => {
    const over = ok({ ...uploaded, status: "ended" as const, consent: null });
    const asked = stageAfterMeetingLookedAt(looking, over);

    expect(asked).toEqual({ ...heldForAnother, kind: "confirming-held-discard", discard: "from-this-phone-only" });
    expect(stageAfterSafeAnswer(asked)).toEqual(heldForAnother);
  });

  it("takes back its question once the kept recording turns out to be of a Meeting this phone may not end", () => {
    const kept = { end: heldForAnother.end, recording };
    const asked = stageAfterMeetingLookedAt(looking, timedOut);

    expect(stageOnceKeptChanges(asked, kept)).toEqual({ ...heldForAnother, discardProblem: "meeting-still-going" });
    expect(stageOnceKeptChanges(looking, kept)).toEqual({ ...looking, end: kept.end });
    expect(stageOnceKeptChanges(heldForAnother, kept)).toBe(heldForAnother);
    expect(stageOnceKeptChanges(held, { ...kept, recording: { ...recording } })).toBe(held);
    expect(stageOnceKeptChanges({ kind: "ready" }, kept)).toEqual({ kind: "ready" });
  });

  it("lets Back to home go at once, held or not, since a held recording is kept", () => {
    expect(afterBackHomePressed(held)).toEqual({ kind: "go-home" });
    expect(afterBackHomePressed({ kind: "finished", end: { kind: "too-large" } })).toEqual({ kind: "go-home" });
  });
});

describe("Back to home during an upload", () => {
  const asked = { kind: "confirming-leave-during-upload", recording } as const;

  it("asks first, and staying goes back to the upload", () => {
    expect(afterBackHomePressed({ kind: "uploading", recording })).toEqual({ kind: "stay", stage: asked });
    expect(stageAfterSafeAnswer(asked)).toEqual({ kind: "uploading", recording });
  });

  it("leaves how the upload ended as it is when staying comes after it", () => {
    const failed = { kind: "finished", end: { kind: "unreachable" }, held: recording } as const;

    expect(stageAfterSafeAnswer(failed)).toBe(failed);
  });

  it.each([
    [{ kind: "stopping", capture }],
    [asked],
  ] as const)("stays at %j, which never goes home unasked", (stage) => {
    expect(afterBackHomePressed(stage)).toEqual({ kind: "stay", stage });
  });
});

describe("swipeMayLeave", () => {
  it.each([
    [{ kind: "opening" }, true],
    [{ kind: "ready" }, true],
    [{ kind: "starting" }, true],
    [{ kind: "recording", capture }, false],
    [{ kind: "confirming-discard", capture }, false],
    [{ kind: "stopping", capture }, false],
    [{ kind: "uploading", recording }, false],
    [{ kind: "confirming-leave-during-upload", recording }, false],
    [{ kind: "finished", end: { kind: "unreachable" }, held: recording }, true],
    [{ kind: "confirming-held-discard", end: { kind: "unreachable" }, held: recording, discard: "ends-the-meeting" }, true],
    [{ kind: "finished", end: { kind: "too-large" } }, true],
  ] as const)("on %j is %s, so a swipe never loses a recording unasked", (stage, may) => {
    expect(swipeMayLeave(stage)).toBe(may);
  });
});

describe("leavingTheRecorder", () => {
  it.each([
    [{ kind: "opening" }, { kind: "nothing-held" }],
    [{ kind: "opened", opening: { kind: "needs-consent" } }, { kind: "nothing-held" }],
    [{ kind: "ready" }, { kind: "nothing-held" }],
    [{ kind: "starting" }, { kind: "cancel-start" }],
    [{ kind: "recording", capture }, { kind: "stop-and-discard" }],
    [{ kind: "confirming-discard", capture }, { kind: "stop-and-discard" }],
    [{ kind: "stopping", capture }, { kind: "upload-goes-on" }],
    [{ kind: "uploading", recording }, { kind: "upload-goes-on" }],
    [{ kind: "confirming-leave-during-upload", recording }, { kind: "upload-goes-on" }],
    [{ kind: "finished", end: { kind: "unreachable" }, held: recording }, { kind: "recording-kept" }],
    [
      { kind: "confirming-held-discard", end: { kind: "unreachable" }, held: recording, discard: "ends-the-meeting" },
      { kind: "recording-kept" },
    ],
    [{ kind: "finished", end: { kind: "too-large" } }, { kind: "nothing-held" }],
  ] as const)("leaving %j means %j", (stage, leaving) => {
    expect(leavingTheRecorder(stage)).toEqual(leaving);
  });
});

describe("recorderHoldsSomething", () => {
  it.each([
    [{ kind: "opening" }, false],
    [{ kind: "opened", opening: { kind: "needs-consent" } }, false],
    [{ kind: "ready" }, false],
    [{ kind: "finished", end: { kind: "too-large" } }, false],
    [{ kind: "starting" }, true],
    [{ kind: "recording", capture }, true],
    [{ kind: "confirming-discard", capture }, true],
    [{ kind: "stopping", capture }, true],
    [{ kind: "uploading", recording }, true],
    [{ kind: "confirming-leave-during-upload", recording }, true],
    [{ kind: "finished", end: { kind: "unreachable" }, held: recording }, true],
  ] as const)("on %j is %s", (stage, holds) => {
    expect(recorderHoldsSomething(stage)).toBe(holds);
  });
});

describe("afterStartOnceLeft", () => {
  it("stops and removes a recording that started after the screen went, and has nothing to do for one that didn't", () => {
    expect(afterStartOnceLeft({ ok: true, value: undefined })).toEqual({ kind: "stop-and-discard" });
    expect(afterStartOnceLeft({ ok: false, error: "microphone-denied" })).toEqual({ kind: "nothing-held" });
  });
});

describe("afterStopped", () => {
  const empty = { ...recording, sizeBytes: 0 };

  it.each(["carried-on", "given-up"] as const)("uploads what was recorded, and cleans up after a failed stop: %s", (meanwhile) => {
    expect(afterStopped(ok(recording), meanwhile)).toEqual({ kind: "upload", recording });
    expect(afterStopped(err("unavailable"), meanwhile)).toEqual({ kind: "clean-up", failure: "unavailable" });
  });

  it("counts an empty recording as lost only when the person gave it up by ending the session meanwhile", () => {
    expect(afterStopped(ok(empty), "given-up")).toEqual({ kind: "clean-up", failure: "unavailable" });
    expect(afterStopped(ok(empty), "carried-on")).toEqual({ kind: "upload", recording: empty });
  });
});

describe("afterStopFailed", () => {
  it("offers Start again while the screen is still there, and counts the recording as thrown away once it's gone", () => {
    expect(afterStopFailed("unavailable", "on-screen")).toEqual({
      fate: "nothing-recorded",
      stage: { kind: "ready", notice: "record.cantRecord" },
    });
    expect(afterStopFailed("unavailable", "left")).toEqual({ fate: "thrown-away" });
  });
});
