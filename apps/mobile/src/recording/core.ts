import { MAX_AUDIO_BYTES, type MeetingErrors, type MeetingView, type Result, type UploadSlotView } from "@kin/shared";
import type { RequestFailure } from "../session/core";

export type GetMeetingError = MeetingErrors["get"] | RequestFailure;
export type RequestUploadSlotError = MeetingErrors["requestUploadSlot"] | RequestFailure;
export type ConfirmUploadError = MeetingErrors["confirmUpload"] | RequestFailure;

export type Recording = {
  readonly uri: string;
  readonly sizeBytes: number;
};

export type RecorderFailure = "microphone-denied" | "unavailable";
export type PutOutcome = "stored" | "slot-refused" | "unreachable";

export type UploadEnd =
  | { readonly kind: "uploaded"; readonly meeting: MeetingView }
  | { readonly kind: "already-uploaded" }
  | { readonly kind: "nothing-recorded" }
  | { readonly kind: "too-large" }
  | { readonly kind: "consent-needed" }
  | { readonly kind: "too-many-meetings-today" }
  | { readonly kind: "meeting-not-found" }
  | { readonly kind: "unreachable" };

export type UploadStep =
  | { readonly kind: "request-slot"; readonly attempt: number }
  | { readonly kind: "put"; readonly slot: UploadSlotView; readonly attempt: number }
  | { readonly kind: "confirm" }
  | { readonly kind: "done"; readonly end: UploadEnd }
  | { readonly kind: "session-ended" };

const SLOT_ATTEMPTS = 2;

const done = (end: UploadEnd): UploadStep => ({ kind: "done", end });
const doneAs = (kind: Exclude<UploadEnd["kind"], "uploaded">): UploadStep => done({ kind });

export const beforeUpload = (recording: Recording): UploadStep => {
  if (recording.sizeBytes === 0) return doneAs("nothing-recorded");
  if (recording.sizeBytes > MAX_AUDIO_BYTES) return doneAs("too-large");
  return { kind: "request-slot", attempt: 1 };
};

const afterRecordingMemberError = (
  error: RequestFailure | MeetingErrors["get"] | "consent-missing" | "not-recording-member",
): UploadStep => {
  switch (error) {
    case "consent-missing":
    case "not-recording-member":
      return doneAs("consent-needed");
    case "meeting-not-found":
      return doneAs("meeting-not-found");
    case "unreachable":
      return doneAs("unreachable");
    case "signed-out":
    case "household-not-set-up":
      return { kind: "session-ended" };
  }
};

export const afterSlot = (result: Result<UploadSlotView, RequestUploadSlotError>, attempt: number): UploadStep => {
  if (result.ok) return { kind: "put", slot: result.value, attempt };
  switch (result.error) {
    case "meeting-not-in-progress":
      return doneAs("already-uploaded");
    case "too-many-meetings-today":
      return doneAs("too-many-meetings-today");
    default:
      return afterRecordingMemberError(result.error);
  }
};

export const afterPut = (outcome: PutOutcome, attempt: number): UploadStep => {
  switch (outcome) {
    case "stored":
      return { kind: "confirm" };
    case "slot-refused":
      return attempt < SLOT_ATTEMPTS ? { kind: "request-slot", attempt: attempt + 1 } : doneAs("unreachable");
    case "unreachable":
      return doneAs("unreachable");
  }
};

export const afterConfirm = (result: Result<MeetingView, ConfirmUploadError>): UploadStep => {
  if (result.ok) return done({ kind: "uploaded", meeting: result.value });
  switch (result.error) {
    case "audio-too-large":
      return doneAs("too-large");
    case "audio-not-uploaded":
      return doneAs("unreachable");
    default:
      return afterRecordingMemberError(result.error);
  }
};

export type RecordingStart =
  | { readonly kind: "may-record" }
  | { readonly kind: "refused"; readonly end: UploadEnd }
  | { readonly kind: "session-ended" };

export const recordingStartAfterSlot = (result: Result<UploadSlotView, RequestUploadSlotError>): RecordingStart => {
  const step = afterSlot(result, 1);
  switch (step.kind) {
    case "put":
      return { kind: "may-record" };
    case "done":
      return { kind: "refused", end: step.end };
    default:
      return { kind: "session-ended" };
  }
};

export type UploadOutcome = UploadEnd | { readonly kind: "session-ended" };

export const discardsRecording = (outcome: UploadOutcome): boolean => outcome.kind !== "unreachable";

export const slotUrlIsSafe = (url: string, build: { readonly development: boolean }): boolean => {
  const protocol = URL.parse(url)?.protocol;
  return protocol === "https:" || (build.development && protocol === "http:");
};
