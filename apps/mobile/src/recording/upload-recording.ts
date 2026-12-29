import type { Session } from "../session/SessionProvider";
import {
  afterConfirm,
  afterPut,
  afterSlotAnswer,
  beforeUpload,
  afterUploadEnded,
  isFinished,
  withStep,
  type FinishedStep,
  type UploadOutcome,
  type UploadProgress,
  type UploadStep,
} from "./core";
import { openUploadSlot } from "./open-upload-slot";
import type { AudioRecorder, RecordingUploader } from "./ports";
import { settleNote, type NotesOnThisPhone, type UnsentRecording } from "./recording-notes";

export type UploadRecordingDeps = {
  readonly call: Session["call"];
  readonly sessionHeld: Session["sessionHeld"];
  readonly uploader: RecordingUploader;
  readonly recorder: Pick<AudioRecorder, "discard">;
  readonly notes: Pick<NotesOnThisPhone, "isLatest" | "keep" | "nothingToTell" | "stopKeeping" | "thrownAway">;
};

export const uploadRecording = async (
  deps: UploadRecordingDeps,
  { attempt, recording, slotToFollow }: UnsentRecording,
): Promise<UploadOutcome> => {
  const { call, sessionHeld, uploader, recorder, notes } = deps;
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

  notes.stopKeeping(attempt);
  let progress: UploadProgress = { step: beforeUpload(recording), slotToFollow };
  while (!isFinished(progress.step)) {
    progress = withStep(progress, notes.isLatest(attempt) ? await next(progress.step, progress.slotToFollow) : { kind: "session-ended" });
  }
  const outcome: UploadOutcome = progress.step.kind === "done" ? progress.step.end : { kind: "session-ended" };
  const after = afterUploadEnded(outcome, sessionHeld());
  if (after.kind === "keep") {
    notes.keep({ attempt, recording, slotToFollow: progress.slotToFollow, end: after.end });
    return outcome;
  }
  await recorder.discard(recording);
  await settleNote(notes, attempt, after.fate);
  return outcome;
};
