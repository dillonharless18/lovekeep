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

export type RecorderStage =
  | { readonly kind: "opening" }
  | { readonly kind: "opened"; readonly opening: Exclude<RecorderOpening, { kind: "ready" }> }
  | { readonly kind: "ready"; readonly notice?: RecorderNotice }
  | { readonly kind: "starting" }
  | { readonly kind: "recording"; readonly startedAt: Date }
  | { readonly kind: "stopping"; readonly startedAt: Date }
  | { readonly kind: "uploading"; readonly recording: Recording }
  | { readonly kind: "finished"; readonly end: UploadEnd; readonly held?: Recording };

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

export const stageAfterUpload = (outcome: UploadOutcome, recording: Recording): RecorderStage | undefined => {
  if (outcome.kind === "session-ended") return undefined;
  if (canRecordAgainAfter(outcome)) return { kind: "ready", notice: uploadEndMessage(outcome) };
  return discardsRecording(outcome) ? { kind: "finished", end: outcome } : { kind: "finished", end: outcome, held: recording };
};

export type LeavingTheRecorder = "stop-and-discard" | "discard-held" | "nothing-held";

export const leavingTheRecorder = (stage: RecorderStage): LeavingTheRecorder => {
  if (stage.kind === "recording" || stage.kind === "stopping") return "stop-and-discard";
  if (stage.kind === "finished" && stage.held) return "discard-held";
  return "nothing-held";
};
