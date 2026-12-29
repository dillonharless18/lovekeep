import type { Session } from "../session/SessionProvider";
import {
  afterConfirm,
  afterPut,
  afterSlot,
  beforeUpload,
  afterUploadEnded,
  isFinished,
  endOnceNotToEnd,
  withStep,
  type FinishedStep,
  type UploadEnd,
  type UploadOutcome,
  type UploadProgress,
  type UploadStep,
} from "./core";
import { lookAtTheMeeting, type NotToEndNotes } from "./look-at-the-meeting";
import { openUploadSlot } from "./open-upload-slot";
import type { AudioRecorder, RecordingUploader } from "./ports";
import { settleNote, type NotesOnThisPhone, type UnsentRecording } from "./recording-notes";

export type UploadRecordingDeps = {
  readonly call: Session["call"];
  readonly householdHeld: Session["householdHeld"];
  readonly uploader: RecordingUploader;
  readonly recorder: Pick<AudioRecorder, "discard">;
  readonly notes: NotToEndNotes & Pick<NotesOnThisPhone, "isLatest" | "isNotToEnd" | "keep" | "nothingToTell" | "stopKeeping" | "thrownAway">;
};

export const uploadRecording = async (
  deps: UploadRecordingDeps,
  { attempt, recording, slotToFollow }: UnsentRecording,
): Promise<UploadOutcome> => {
  const { call, householdHeld, uploader, recorder, notes } = deps;
  const { meetingId, slotNumber } = attempt;
  const look = () => lookAtTheMeeting(call, notes, meetingId);
  const openSlotAfter = (after: number) =>
    openUploadSlot({ call, look }, meetingId, { recording: slotNumber, after }, () => notes.isLatest(attempt));
  const next = async (step: Exclude<UploadStep, FinishedStep>, after: number): Promise<UploadStep> => {
    switch (step.kind) {
      case "request-slot":
        return afterSlot(await openSlotAfter(after), step.attempt);
      case "put":
        return afterPut(await uploader.put(recording, step.slot), step.attempt);
      case "confirm":
        return afterConfirm(await call((api, token) => api.confirmUpload(token, meetingId)), step);
    }
  };

  const sessionsEndedBefore = notes.sessionsEnded();
  notes.stopKeeping(attempt);
  let progress: UploadProgress = { step: beforeUpload(recording), slotToFollow };
  while (!isFinished(progress.step)) {
    progress = withStep(progress, notes.isLatest(attempt) ? await next(progress.step, progress.slotToFollow) : { kind: "session-ended" });
  }
  const endOnceKnown = notes.isNotToEnd(meetingId) ? endOnceNotToEnd : (end: UploadEnd) => end;
  const outcome: UploadOutcome = progress.step.kind === "done" ? endOnceKnown(progress.step.end) : { kind: "session-ended" };
  const after = afterUploadEnded(outcome, { householdHeld: householdHeld(), endedMeanwhile: notes.sessionsEnded() !== sessionsEndedBefore });
  if (after.kind === "keep") {
    notes.keep({ attempt, recording, slotToFollow: progress.slotToFollow, end: after.end });
    return outcome;
  }
  await recorder.discard(recording);
  await settleNote(notes, attempt, after.fate);
  return outcome;
};
