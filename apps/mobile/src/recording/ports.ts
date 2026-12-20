import type { Result, UploadSlotView } from "@kin/shared";
import type { PutOutcome, RecorderFailure, Recording } from "./core";

export type AudioRecorder = {
  readonly start: () => Promise<Result<void, RecorderFailure>>;
  readonly pause: () => Promise<Result<void, "unavailable">>;
  readonly resume: () => Promise<Result<void, "unavailable">>;
  readonly stop: () => Promise<Result<Recording, "unavailable">>;
  readonly discard: (recording: Recording) => Promise<void>;
  readonly clearLeftovers: () => Promise<void>;
  readonly decibels: () => number | undefined;
  readonly capturing: () => boolean | undefined;
};

export type RecordingUploader = {
  readonly put: (recording: Recording, slot: UploadSlotView) => Promise<PutOutcome>;
};
