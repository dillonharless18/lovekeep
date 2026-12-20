import type { Result } from "@kin/shared";
import {
  canRecordAgainAfter,
  canTryAgainAfter,
  discardsRecording,
  uploadEndMessage,
  type RecorderFailure,
  type RecorderOpening,
  type Recording,
  type RecordingStart,
  type UploadEnd,
  type UploadEndMessage,
  type UploadOutcome,
} from "./core";

export type RecorderNotice = UploadEndMessage | "record.microphoneDenied" | "record.cantRecord";

export type Capture =
  | { readonly kind: "running"; readonly recordedMs: number; readonly since: Date }
  | { readonly kind: "paused"; readonly recordedMs: number; readonly by: "system" };

export const recordedMsAt = (capture: Capture, now: Date): number =>
  capture.kind === "running" ? capture.recordedMs + now.getTime() - capture.since.getTime() : capture.recordedMs;

export type RecorderStage =
  | { readonly kind: "opening" }
  | { readonly kind: "opened"; readonly opening: Exclude<RecorderOpening, { kind: "ready" }> }
  | { readonly kind: "ready"; readonly notice?: RecorderNotice }
  | { readonly kind: "starting" }
  | { readonly kind: "recording"; readonly capture: Capture }
  | { readonly kind: "stopping"; readonly capture: Capture }
  | { readonly kind: "uploading"; readonly recording: Recording }
  | { readonly kind: "finished"; readonly end: UploadEnd; readonly held?: Recording };

export type OpenedStage = Extract<RecorderStage, { kind: "opened" }>;
export type FinishedStage = Extract<RecorderStage, { kind: "finished" }>;

export const stageAfterOpening = (opening: RecorderOpening): RecorderStage =>
  opening.kind === "ready" ? { kind: "ready" } : { kind: "opened", opening };

export type StartDecision =
  | { readonly kind: "start-recorder" }
  | { readonly kind: "show"; readonly stage: RecorderStage }
  | { readonly kind: "session-ended" };

export const afterStartChecked = (start: RecordingStart): StartDecision => {
  switch (start.kind) {
    case "may-record":
      return { kind: "start-recorder" };
    case "session-ended":
      return { kind: "session-ended" };
    case "refused":
      return {
        kind: "show",
        stage: canTryAgainAfter(start.end)
          ? { kind: "ready", notice: uploadEndMessage(start.end) }
          : { kind: "finished", end: start.end },
      };
  }
};

export const stageAfterRecorderFailed = (failure: RecorderFailure): RecorderStage => ({
  kind: "ready",
  notice: failure === "microphone-denied" ? "record.microphoneDenied" : "record.cantRecord",
});

export const stageAfterRecorderStarted = (started: Result<void, RecorderFailure>, now: Date): RecorderStage =>
  started.ok
    ? { kind: "recording", capture: { kind: "running", recordedMs: 0, since: now } }
    : stageAfterRecorderFailed(started.error);

const captureAfterListening = (capture: Capture, capturing: boolean, now: Date): Capture => {
  if (capture.kind === "running" && !capturing) return { kind: "paused", recordedMs: recordedMsAt(capture, now), by: "system" };
  if (capture.kind === "paused" && capturing) return { kind: "running", recordedMs: capture.recordedMs, since: now };
  return capture;
};

export const stageAfterListening = (stage: RecorderStage, capturing: boolean | undefined, now: Date): RecorderStage => {
  if (stage.kind !== "recording" || capturing === undefined) return stage;
  const capture = captureAfterListening(stage.capture, capturing, now);
  return capture === stage.capture ? stage : { kind: "recording", capture };
};

export const stageAfterUpload = (outcome: UploadOutcome, recording: Recording): RecorderStage | undefined => {
  if (outcome.kind === "session-ended") return undefined;
  if (canRecordAgainAfter(outcome)) return { kind: "ready", notice: uploadEndMessage(outcome) };
  return discardsRecording(outcome) ? { kind: "finished", end: outcome } : { kind: "finished", end: outcome, held: recording };
};

export type LeavingTheRecorder =
  | { readonly kind: "cancel-start" }
  | { readonly kind: "stop-and-discard" }
  | { readonly kind: "discard-when-upload-ends" }
  | { readonly kind: "discard-held"; readonly recording: Recording }
  | { readonly kind: "nothing-held" };

export const leavingTheRecorder = (stage: RecorderStage): LeavingTheRecorder => {
  switch (stage.kind) {
    case "starting":
      return { kind: "cancel-start" };
    case "recording":
      return { kind: "stop-and-discard" };
    case "stopping":
    case "uploading":
      return { kind: "discard-when-upload-ends" };
    case "finished":
      return stage.held ? { kind: "discard-held", recording: stage.held } : { kind: "nothing-held" };
    case "opening":
    case "opened":
    case "ready":
      return { kind: "nothing-held" };
  }
};

export const followsOutsideLinks = (stage: RecorderStage) => leavingTheRecorder(stage).kind === "nothing-held";

export const afterStartOnceLeft = (
  started: Result<void, RecorderFailure>,
): Extract<LeavingTheRecorder, { kind: "stop-and-discard" | "nothing-held" }> =>
  started.ok ? { kind: "stop-and-discard" } : { kind: "nothing-held" };

export const stageAfterStopFailed = (failure: RecorderFailure, screen: "on-screen" | "left"): RecorderStage | undefined =>
  screen === "on-screen" ? stageAfterRecorderFailed(failure) : undefined;

export const recordingToRemoveOnceLeft = (outcome: UploadOutcome, recording: Recording): Recording | undefined =>
  discardsRecording(outcome) ? undefined : recording;
