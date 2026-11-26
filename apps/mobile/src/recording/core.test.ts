import { err, MAX_AUDIO_BYTES, MeetingId, ok, type MeetingView, type UploadSlotView } from "@kin/shared";
import {
  afterConfirm,
  afterPut,
  afterSlot,
  beforeUpload,
  discardsRecording,
  recordingStartAfterSlot,
  slotUrlIsSafe,
} from "./core";

const slot: UploadSlotView = {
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
};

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
    ["not-recording-member", "consent-needed"],
    ["meeting-not-in-progress", "already-uploaded"],
    ["too-many-meetings-today", "too-many-meetings-today"],
    ["meeting-not-found", "meeting-not-found"],
    ["unreachable", "unreachable"],
  ] as const)("ends a refused slot's %s as %s", (error, kind) => {
    expect(afterSlot(err(error), 1)).toEqual({ kind: "done", end: { kind } });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(afterSlot(err(error), 1)).toEqual({ kind: "session-ended" });
  });
});

describe("afterPut", () => {
  it("confirms stored audio", () => {
    expect(afterPut("stored", 1)).toEqual({ kind: "confirm" });
  });

  it("asks for a fresh slot once when Blob Storage refuses the first, as an expired one", () => {
    expect(afterPut("slot-refused", 1)).toEqual({ kind: "request-slot", attempt: 2 });
    expect(afterPut("slot-refused", 2)).toEqual({ kind: "done", end: { kind: "unreachable" } });
  });

  it("stops when the storage can't be reached", () => {
    expect(afterPut("unreachable", 1)).toEqual({ kind: "done", end: { kind: "unreachable" } });
  });
});

describe("afterConfirm", () => {
  it("ends with the uploaded Meeting", () => {
    expect(afterConfirm(ok(uploaded))).toEqual({ kind: "done", end: { kind: "uploaded", meeting: uploaded } });
  });

  it.each([
    ["audio-too-large", "too-large"],
    ["audio-not-uploaded", "unreachable"],
    ["consent-missing", "consent-needed"],
    ["meeting-not-found", "meeting-not-found"],
  ] as const)("ends a refused confirm's %s as %s", (error, kind) => {
    expect(afterConfirm(err(error))).toEqual({ kind: "done", end: { kind } });
  });
});

describe("recordingStartAfterSlot", () => {
  it("lets recording start once the API would take the audio", () => {
    expect(recordingStartAfterSlot(ok(slot))).toEqual({ kind: "may-record" });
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

  it("leaves a lost session to the session", () => {
    expect(recordingStartAfterSlot(err("signed-out"))).toEqual({ kind: "session-ended" });
  });
});

describe("discardsRecording", () => {
  it("keeps the recording on the phone only while its upload can be tried again", () => {
    expect(discardsRecording({ kind: "unreachable" })).toBe(false);
  });

  it.each([
    { kind: "uploaded", meeting: uploaded },
    { kind: "already-uploaded" },
    { kind: "nothing-recorded" },
    { kind: "too-large" },
    { kind: "consent-needed" },
    { kind: "too-many-meetings-today" },
    { kind: "meeting-not-found" },
    { kind: "session-ended" },
  ] as const)("removes it from the phone after $kind", (outcome) => {
    expect(discardsRecording(outcome)).toBe(true);
  });
});

describe("slotUrlIsSafe", () => {
  it("sends a recording only over https, or over http to a development build's own backend", () => {
    expect(slotUrlIsSafe("https://kinaudio.blob.core.windows.net/a?sig=s", { development: false })).toBe(true);
    expect(slotUrlIsSafe("http://192.168.1.20:3000/fake-audio-uploads/a?slot=1", { development: false })).toBe(false);
    expect(slotUrlIsSafe("http://192.168.1.20:3000/fake-audio-uploads/a?slot=1", { development: true })).toBe(true);
    expect(slotUrlIsSafe("ftp://kinaudio.example/a", { development: true })).toBe(false);
  });
});
