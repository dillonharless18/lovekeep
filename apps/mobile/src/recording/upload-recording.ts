import type { Session } from "../session/SessionProvider";
import {
  afterConfirm,
  afterPut,
  afterSlotAnswer,
  beforeUpload,
  recordingFateAfter,
  isFinished,
  withStep,
  type Recording,
  type FinishedStep,
  type UploadOutcome,
  type UploadProgress,
  type UploadStep,
} from "./core";
import { openUploadSlot } from "./open-upload-slot";
import type { AudioRecorder, RecordingUploader } from "./ports";
import { settleNote, type NotesOnThisPhone, type RecordingAttempt } from "./recording-notes";

export type UploadRecordingDeps = {
  readonly call: Session["call"];
  readonly uploader: RecordingUploader;
  readonly recorder: Pick<AudioRecorder, "discard">;
  readonly notes: Pick<NotesOnThisPhone, "isLatest" | "nothingToTell" | "thrownAway">;
};

export type UploadEnding = { readonly outcome: UploadOutcome; readonly slotToFollow: number };

export const uploadRecording = async (
  deps: UploadRecordingDeps,
  attempt: RecordingAttempt,
  recording: Recording,
  slotToFollow: number,
): Promise<UploadEnding> => {
  const { call, uploader, recorder, notes } = deps;
  const { meetingId, slotNumber } = attempt;
  const openSlotAfter = (after: number) =>
    openUploadSlot(call, meetingId, { recording: slotNumber, after }, () => notes.isLatest(attempt));
  const next = async (step: Exclude<UploadStep, FinishedStep>, after: number): Promise<UploadStep> => {
    switch (step.kind) {
      case "request-slot":
        return afterSlotAnswer(await openSlotAfter(after), step);
      case "put":
        return afterPut(await uploader.put(recording, step.slot), step.attempt);
      case "confirm":
        return afterConfirm(await call((api, token) => api.confirmUpload(token, meetingId)), step.attempt);
    }
  };

  let progress: UploadProgress = { step: beforeUpload(recording), slotToFollow };
  while (!isFinished(progress.step)) {
    progress = withStep(progress, notes.isLatest(attempt) ? await next(progress.step, progress.slotToFollow) : { kind: "session-ended" });
  }
  const outcome: UploadOutcome = progress.step.kind === "done" ? progress.step.end : { kind: "session-ended" };
  const ending = { outcome, slotToFollow: progress.slotToFollow };
  const fate = recordingFateAfter(outcome);
  if (fate === "held") return ending;
  await recorder.discard(recording);
  await settleNote(notes, attempt, fate);
  return ending;
};
