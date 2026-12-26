import type { MeetingId } from "@kin/shared";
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
import type { RecordingNote } from "./notes";

export type UploadRecordingDeps = {
  readonly call: Session["call"];
  readonly uploader: RecordingUploader;
  readonly recorder: Pick<AudioRecorder, "discard">;
  readonly notes: {
    readonly holding: (note: RecordingNote) => Promise<void>;
    readonly nothingToTell: (meetingId: MeetingId) => Promise<void>;
    readonly thrownAway: (meetingId: MeetingId) => Promise<unknown>;
  };
};

export const uploadRecording = async (
  deps: UploadRecordingDeps,
  meetingId: MeetingId,
  recording: Recording,
): Promise<UploadOutcome> => {
  const { call, uploader, recorder, notes } = deps;
  const next = async (step: Exclude<UploadStep, FinishedStep>): Promise<UploadStep> => {
    switch (step.kind) {
      case "request-slot":
        return afterSlot(await call((api, token) => api.requestUploadSlot(token, meetingId)), step.attempt);
      case "put":
        await notes.holding({ meetingId, slotNumber: step.slot.slotNumber });
        return afterPut(await uploader.put(recording, step.slot), step.attempt);
      case "confirm":
        return afterConfirm(await call((api, token) => api.confirmUpload(token, meetingId)));
    }
  };

  let step = beforeUpload(recording);
  while (!isFinished(step)) step = await next(step);
  const outcome: UploadOutcome = step.kind === "done" ? step.end : { kind: "session-ended" };
  const fate = recordingFateAfter(outcome);
  if (fate === "held") return outcome;
  await recorder.discard(recording);
  await (fate === "thrown-away" ? notes.thrownAway(meetingId) : notes.nothingToTell(meetingId));
  return outcome;
};
