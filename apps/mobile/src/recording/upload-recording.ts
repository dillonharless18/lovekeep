import type { Session } from "../session/SessionProvider";
import {
  afterConfirm,
  afterPut,
  afterSlot,
  beforeUpload,
  recordingFateAfter,
  isFinished,
  type Recording,
  type FinishedStep,
  type UploadOutcome,
  type UploadStep,
} from "./core";
import type { AudioRecorder, RecordingUploader } from "./ports";
import { settleNote, type NotesOnThisPhone, type RecordingAttempt } from "./recording-notes";

export type UploadRecordingDeps = {
  readonly call: Session["call"];
  readonly uploader: RecordingUploader;
  readonly recorder: Pick<AudioRecorder, "discard">;
  readonly notes: Pick<NotesOnThisPhone, "isLatest" | "nothingToTell" | "thrownAway">;
};

export const uploadRecording = async (
  deps: UploadRecordingDeps,
  attempt: RecordingAttempt,
  recording: Recording,
): Promise<UploadOutcome> => {
  const { call, uploader, recorder, notes } = deps;
  const { meetingId, slotNumber } = attempt;
  const next = async (step: Exclude<UploadStep, FinishedStep>): Promise<UploadStep> => {
    switch (step.kind) {
      case "request-slot":
        return afterSlot(await call((api, token) => api.requestUploadSlot(token, meetingId, { recording: slotNumber })), step.attempt);
      case "put":
        return afterPut(await uploader.put(recording, step.slot), step.attempt);
      case "confirm":
        return afterConfirm(await call((api, token) => api.confirmUpload(token, meetingId)));
    }
  };

  let step = beforeUpload(recording);
  while (!isFinished(step)) step = notes.isLatest(attempt) ? await next(step) : { kind: "session-ended" };
  const outcome: UploadOutcome = step.kind === "done" ? step.end : { kind: "session-ended" };
  const fate = recordingFateAfter(outcome);
  if (fate === "held") return outcome;
  await recorder.discard(recording);
  await settleNote(notes, attempt, fate);
  return outcome;
};
