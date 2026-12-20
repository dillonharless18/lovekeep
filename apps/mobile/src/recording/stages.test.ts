import { MeetingId, type MeetingView } from "@kin/shared";
import {
  afterStartChecked,
  afterStartOnceLeft,
  followsOutsideLinks,
  recordingToRemoveOnceLeft,
  leavingTheRecorder,
  stageAfterOpening,
  stageAfterRecorderFailed,
  stageAfterRecorderStarted,
  stageAfterStopFailed,
  stageAfterUpload,
} from "./stages";

const recording = { uri: "file:///cache/ExpoAudio/recording-1.m4a", sizeBytes: 48_000 };
const uploaded: MeetingView = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  status: "uploaded",
  startedAt: "2026-11-21T15:00:00.000Z",
  consent: null,
  failureReason: null,
};

describe("stageAfterOpening", () => {
  it("is ready to record once the Meeting may be recorded, and otherwise says why not", () => {
    expect(stageAfterOpening({ kind: "ready", recordingMember: "Alex" })).toEqual({ kind: "ready" });
    expect(stageAfterOpening({ kind: "needs-consent" })).toEqual({ kind: "opened", opening: { kind: "needs-consent" } });
  });
});

describe("afterStartChecked", () => {
  it("starts the recorder once the API would take the audio", () => {
    expect(afterStartChecked({ kind: "may-record" })).toEqual({ kind: "start-recorder" });
  });

  it("stays ready to try again when Kin can't be reached, and ends on any other refusal", () => {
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
    expect(stageAfterRecorderStarted({ ok: true, value: undefined }, now)).toEqual({ kind: "recording", startedAt: now });
  });

  it("goes back to ready, saying why, when the recorder can't start", () => {
    expect(stageAfterRecorderStarted({ ok: false, error: "microphone-denied" }, now)).toEqual({
      kind: "ready",
      notice: "record.microphoneDenied",
    });
  });
});

describe("stageAfterUpload", () => {
  it("holds the recording only while its upload can be tried again, or go up once subscribed", () => {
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
    expect(stageAfterUpload({ kind: "too-large" }, recording)).toEqual({ kind: "finished", end: { kind: "too-large" } });
  });

  it("offers recording again after an empty recording, and leaves a lost session to the session", () => {
    expect(stageAfterUpload({ kind: "nothing-recorded" }, recording)).toEqual({
      kind: "ready",
      notice: "record.nothingRecorded",
    });
    expect(stageAfterUpload({ kind: "session-ended" }, recording)).toBeUndefined();
  });
});

describe("leavingTheRecorder", () => {
  const startedAt = new Date("2026-11-21T15:00:00.000Z");

  it.each([
    [{ kind: "opening" }, { kind: "nothing-held" }],
    [{ kind: "opened", opening: { kind: "needs-consent" } }, { kind: "nothing-held" }],
    [{ kind: "ready" }, { kind: "nothing-held" }],
    [{ kind: "starting" }, { kind: "cancel-start" }],
    [{ kind: "recording", startedAt }, { kind: "stop-and-discard" }],
    [{ kind: "stopping", startedAt }, { kind: "discard-when-upload-ends" }],
    [{ kind: "uploading", recording }, { kind: "discard-when-upload-ends" }],
    [{ kind: "finished", end: { kind: "unreachable" }, held: recording }, { kind: "discard-held", recording }],
    [{ kind: "finished", end: { kind: "too-large" } }, { kind: "nothing-held" }],
  ] as const)("leaving %j means %j", (stage, leaving) => {
    expect(leavingTheRecorder(stage)).toEqual(leaving);
  });
});

describe("followsOutsideLinks", () => {
  const startedAt = new Date("2026-11-21T15:00:00.000Z");

  it.each([
    [{ kind: "opening" }, true],
    [{ kind: "opened", opening: { kind: "needs-consent" } }, true],
    [{ kind: "ready" }, true],
    [{ kind: "finished", end: { kind: "too-large" } }, true],
    [{ kind: "starting" }, false],
    [{ kind: "recording", startedAt }, false],
    [{ kind: "stopping", startedAt }, false],
    [{ kind: "uploading", recording }, false],
    [{ kind: "finished", end: { kind: "unreachable" }, held: recording }, false],
  ] as const)("on %j is %s", (stage, follows) => {
    expect(followsOutsideLinks(stage)).toBe(follows);
  });
});

describe("afterStartOnceLeft", () => {
  it("stops and removes a recording that started after the screen went, and has nothing to do for one that didn't", () => {
    expect(afterStartOnceLeft({ ok: true, value: undefined })).toEqual({ kind: "stop-and-discard" });
    expect(afterStartOnceLeft({ ok: false, error: "microphone-denied" })).toEqual({ kind: "nothing-held" });
  });
});

describe("stageAfterStopFailed", () => {
  it("says a stop failed only while the screen is still there", () => {
    expect(stageAfterStopFailed("unavailable", "on-screen")).toEqual({ kind: "ready", notice: "record.cantRecord" });
    expect(stageAfterStopFailed("unavailable", "left")).toBeUndefined();
  });
});

describe("recordingToRemoveOnceLeft", () => {
  it("removes the recording an upload still holds once the screen has gone, and nothing else", () => {
    expect(recordingToRemoveOnceLeft({ kind: "unreachable" }, recording)).toEqual(recording);
    expect(recordingToRemoveOnceLeft({ kind: "uploaded", meeting: uploaded }, recording)).toBeUndefined();
    expect(recordingToRemoveOnceLeft({ kind: "session-ended" }, recording)).toBeUndefined();
  });
});
