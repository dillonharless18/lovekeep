import type { MeetingId } from "@kin/shared";
import type { Session } from "../session/SessionProvider";
import {
  afterConfirm,
  afterPut,
  afterSlot,
  beforeUpload,
  discardsRecording,
  type Recording,
  type UploadOutcome,
  type UploadStep,
} from "./core";
import type { AudioRecorder, RecordingUploader } from "./ports";

export type UploadRecordingDeps = {
  readonly call: Session["call"];
  readonly uploader: RecordingUploader;
  readonly recorder: Pick<AudioRecorder, "discard">;
};

export const uploadRecording = async (
  deps: UploadRecordingDeps,
  meetingId: MeetingId,
  recording: Recording,
): Promise<UploadOutcome> => {
  const { call, uploader, recorder } = deps;
  const next = async (step: UploadStep): Promise<UploadStep> => {
    switch (step.kind) {
      case "request-slot":
        return afterSlot(await call((api, token) => api.requestUploadSlot(token, meetingId)), step.attempt);
      case "put":
        return afterPut(await uploader.put(recording, step.slot), step.attempt);
      case "confirm":
        return afterConfirm(await call((api, token) => api.confirmUpload(token, meetingId)));
      case "done":
      case "session-ended":
        return step;
    }
  };

  let step = beforeUpload(recording);
  while (step.kind !== "done" && step.kind !== "session-ended") step = await next(step);
  const outcome: UploadOutcome = step.kind === "done" ? step.end : { kind: "session-ended" };
  if (discardsRecording(outcome)) await recorder.discard(recording);
  return outcome;
};
