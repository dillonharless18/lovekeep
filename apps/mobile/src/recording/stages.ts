import { LONGEST_MEETING_SECONDS, type MeetingView, type Result } from "@lovekeep/shared";
import { discardNewsAfter, type DiscardAnswer, type DiscardNews } from "./notes";
import type { KeptRecording } from "./recording-notes";
import {
  canRecordAgainAfter,
  mayStartAgainAfter,
  discardOnceAsked,
  discardOnceLooked,
  discardsRecording,
  endAfterLook,
  learnsItIsNotToEnd,
  uploadEndMessage,
  type BeforeDiscarding,
  type DiscardProblem,
  type GetMeetingError,
  type HeldDiscard,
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
  | { readonly kind: "paused"; readonly recordedMs: number; readonly by: "member" | "system" };

export const recordedMsAt = (capture: Capture, now: Date): number =>
  capture.kind === "running" ? capture.recordedMs + now.getTime() - capture.since.getTime() : capture.recordedMs;

export type RecorderStage =
  | { readonly kind: "waiting"; readonly waitsFor: LeftBehind }
  | { readonly kind: "opening" }
  | { readonly kind: "opened"; readonly opening: Exclude<RecorderOpening, { kind: "ready" }> }
  | { readonly kind: "ready"; readonly notice?: RecorderNotice }
  | { readonly kind: "starting"; readonly waitsFor?: LeftBehind }
  | { readonly kind: "recording"; readonly capture: Capture }
  | { readonly kind: "confirming-discard"; readonly capture: Capture }
  | { readonly kind: "stopping"; readonly capture: Capture }
  | { readonly kind: "uploading"; readonly recording: Recording }
  | { readonly kind: "confirming-leave-during-upload"; readonly recording: Recording }
  | { readonly kind: "finished"; readonly end: UploadEnd; readonly held?: Recording; readonly looking?: true; readonly discardProblem?: DiscardProblem }
  | { readonly kind: "confirming-held-discard"; readonly end: UploadEnd; readonly held: Recording; readonly discard: HeldDiscard }
  | { readonly kind: "discarded"; readonly news?: DiscardNews };

export type OpenedStage = Extract<RecorderStage, { kind: "opened" }>;
export type FinishedStage = Extract<RecorderStage, { kind: "finished" }>;
export type HeldDiscardStage = Extract<RecorderStage, { kind: "confirming-held-discard" }>;

export type LeftBehind = "upload" | "stop" | "discard" | "start";

const LEFT_BEHIND_IN_WAIT_ORDER = {
  upload: { waitMessage: "record.uploading", losesARecording: true },
  stop: { waitMessage: "record.stillStopping", losesARecording: true },
  discard: { waitMessage: "record.stillStopping", losesARecording: false },
  start: { waitMessage: "record.stillStarting", losesARecording: false },
} as const satisfies Record<LeftBehind, { readonly waitMessage: string; readonly losesARecording: boolean }>;

const WAIT_ORDER = Object.keys(LEFT_BEHIND_IN_WAIT_ORDER) as readonly LeftBehind[];

export const leftBehindIn = (isUnderWay: (leftBehind: LeftBehind) => boolean): LeftBehind | undefined =>
  WAIT_ORDER.find(isUnderWay);

export const losesARecording = (leftBehind: LeftBehind | undefined): boolean =>
  leftBehind !== undefined && LEFT_BEHIND_IN_WAIT_ORDER[leftBehind].losesARecording;

export type RecordingOnThisPhone = { readonly unsettledRecording: boolean; readonly leftBehind: LeftBehind | undefined };

export const slotNobodyRecordsInto = (
  { uploadSlotNumber }: Pick<MeetingView, "uploadSlotNumber">,
  { unsettledRecording, leftBehind }: RecordingOnThisPhone,
): number | undefined => (unsettledRecording || leftBehind ? undefined : uploadSlotNumber);

export const waitMessage = (leftBehind: LeftBehind) => LEFT_BEHIND_IN_WAIT_ORDER[leftBehind].waitMessage;

export const stageOnArrival = (leftBehind: LeftBehind | undefined): RecorderStage =>
  leftBehind ? { kind: "waiting", waitsFor: leftBehind } : { kind: "opening" };

export const stageOnStartPressed = (leftBehind: LeftBehind | undefined): RecorderStage =>
  leftBehind ? { kind: "starting", waitsFor: leftBehind } : { kind: "starting" };

export const stageWhileOpeningWaits = (stage: RecorderStage, leftBehind: LeftBehind | undefined): RecorderStage =>
  stage.kind === "waiting" ? stageOnArrival(leftBehind) : stage;

export const stageWhileStartWaits = (stage: RecorderStage, leftBehind: LeftBehind | undefined): RecorderStage =>
  stage.kind === "starting" ? stageOnStartPressed(leftBehind) : stage;

export const stageAfterOpening = (opening: RecorderOpening): RecorderStage =>
  opening.kind === "ready" ? { kind: "ready" } : { kind: "opened", opening };

export type StartDecision =
  | { readonly kind: "start-recorder"; readonly slotNumber: number }
  | { readonly kind: "show"; readonly stage: RecorderStage }
  | { readonly kind: "session-ended" };

export const afterStartChecked = (start: RecordingStart): StartDecision => {
  switch (start.kind) {
    case "may-record":
      return { kind: "start-recorder", slotNumber: start.slotNumber };
    case "session-ended":
      return { kind: "session-ended" };
    case "refused":
      return {
        kind: "show",
        stage: mayStartAgainAfter(start.end)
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

const runningFrom = (capture: Capture, now: Date): Capture => ({
  kind: "running",
  recordedMs: recordedMsAt(capture, now),
  since: now,
});

const captureAfterCheck = (capture: Capture, capturing: boolean, now: Date): Capture => {
  if (capture.kind === "running" && !capturing) return { kind: "paused", recordedMs: recordedMsAt(capture, now), by: "system" };
  if (capture.kind === "paused" && capture.by === "system" && capturing) return runningFrom(capture, now);
  return capture;
};

const isCapturing = (stage: RecorderStage) => stage.kind === "recording" || stage.kind === "confirming-discard";

export const mayStart = (stage: RecorderStage): boolean => stage.kind === "ready";
export const mayStop = isCapturing;
export const mayDiscardHeld = (stage: RecorderStage): boolean => stage.kind === "confirming-held-discard";

const withCapture = (stage: RecorderStage, next: (capture: Capture) => Capture): RecorderStage => {
  if (!isCapturing(stage)) return stage;
  const capture = next(stage.capture);
  return capture === stage.capture ? stage : { kind: stage.kind, capture };
};

const stageAfterCaptureChecked = (stage: RecorderStage, capturing: boolean | undefined, now: Date): RecorderStage =>
  capturing === undefined ? stage : withCapture(stage, (capture) => captureAfterCheck(capture, capturing, now));

const LONGEST_MEETING_MS = LONGEST_MEETING_SECONDS * 1000;

export type CaptureCheck =
  | { readonly kind: "show"; readonly stage: RecorderStage }
  | { readonly kind: "stop-and-upload"; readonly capture: Capture };

export const afterCaptureChecked = (stage: RecorderStage, capturing: boolean | undefined, now: Date): CaptureCheck => {
  const next = stageAfterCaptureChecked(stage, capturing, now);
  return isCapturing(next) && recordedMsAt(next.capture, now) >= LONGEST_MEETING_MS
    ? { kind: "stop-and-upload", capture: next.capture }
    : { kind: "show", stage: next };
};

export const stageAfterPaused = (stage: RecorderStage, paused: Result<void, "unavailable">, now: Date): RecorderStage =>
  paused.ok
    ? withCapture(stage, (capture) => ({ kind: "paused", recordedMs: recordedMsAt(capture, now), by: "member" }))
    : stage;

export const stageAfterResumed = (stage: RecorderStage, resumed: Result<void, "unavailable">, now: Date): RecorderStage =>
  resumed.ok ? withCapture(stage, (capture) => (capture.kind === "paused" ? runningFrom(capture, now) : capture)) : stage;

export const stageAfterUpload = (outcome: UploadOutcome, recording: Recording): RecorderStage | undefined => {
  if (outcome.kind === "session-ended") return undefined;
  if (canRecordAgainAfter(outcome)) return { kind: "ready", notice: uploadEndMessage(outcome) };
  return discardsRecording(outcome) ? { kind: "finished", end: outcome } : { kind: "finished", end: outcome, held: recording };
};

export const stageWithKept = ({ end, recording }: { readonly end: UploadEnd; readonly recording: Recording }): RecorderStage => ({
  kind: "finished",
  end,
  held: recording,
});

export const stageAfterDiscardAsked = (stage: RecorderStage): RecorderStage =>
  stage.kind === "recording" ? { kind: "confirming-discard", capture: stage.capture } : stage;

const stageAfterDiscardDecided = (end: UploadEnd, held: Recording, decided: BeforeDiscarding): RecorderStage =>
  decided.kind === "refuse"
    ? { kind: "finished", end, held, discardProblem: decided.problem }
    : { kind: "confirming-held-discard", end, held, discard: decided.discard };

export const stageAfterHeldDiscardAsked = (stage: RecorderStage): RecorderStage => {
  if (stage.kind !== "finished" || !stage.held) return stage;
  const { end, held } = stage;
  const asked = discardOnceAsked(end);
  return asked.kind === "look-at-the-meeting" ? { kind: "finished", end, held, looking: true } : stageAfterDiscardDecided(end, held, asked);
};

export const looksAtTheMeeting = (stage: RecorderStage): boolean => stage.kind === "finished" && stage.looking === true;

export const stageAfterMeetingLookedAt = (stage: RecorderStage, looked: Result<MeetingView, GetMeetingError>): RecorderStage =>
  stage.kind === "finished" && stage.held
    ? stageAfterDiscardDecided(endAfterLook(stage.end, looked), stage.held, discardOnceLooked(stage.end, looked))
    : stage;

export const stageOnceKeptChanges = (stage: RecorderStage, { end, recording }: Pick<KeptRecording, "end" | "recording">): RecorderStage => {
  if (stage.kind !== "finished" && stage.kind !== "confirming-held-discard") return stage;
  if (stage.held !== recording || !learnsItIsNotToEnd(stage.end, end)) return stage;
  return stage.kind === "finished" ? { ...stage, end } : { kind: "finished", end, held: recording };
};

export const stageAfterDiscardTold = (
  stage: RecorderStage,
  { answer, discard }: { readonly answer: DiscardAnswer | undefined; readonly discard: HeldDiscard },
): RecorderStage => (stage.kind === "discarded" ? { kind: "discarded", news: discardNewsAfter(answer, discard) } : stage);

export type AfterBackHomePressed =
  | { readonly kind: "go-home" }
  | { readonly kind: "stay"; readonly stage: RecorderStage };

export const stageAfterLeaveDuringUploadAsked = (stage: RecorderStage): RecorderStage =>
  stage.kind === "uploading" ? { kind: "confirming-leave-during-upload", recording: stage.recording } : stage;

export const afterBackHomePressed = (stage: RecorderStage): AfterBackHomePressed =>
  swipeMayLeave(stage)
    ? { kind: "go-home" }
    : { kind: "stay", stage: stageAfterLeaveDuringUploadAsked(stage) };

export const stageAfterSafeAnswer = (stage: RecorderStage): RecorderStage => {
  switch (stage.kind) {
    case "confirming-discard":
      return { kind: "recording", capture: stage.capture };
    case "confirming-held-discard":
      return { kind: "finished", end: stage.end, held: stage.held };
    case "confirming-leave-during-upload":
      return { kind: "uploading", recording: stage.recording };
    default:
      return stage;
  }
};

export type LeavingTheRecorder =
  | { readonly kind: "cancel-start" }
  | { readonly kind: "stop-and-discard" }
  | { readonly kind: "upload-goes-on" }
  | { readonly kind: "recording-kept" }
  | { readonly kind: "nothing-held" };

export const leavingTheRecorder = (stage: RecorderStage): LeavingTheRecorder => {
  switch (stage.kind) {
    case "starting":
      return { kind: "cancel-start" };
    case "recording":
    case "confirming-discard":
      return { kind: "stop-and-discard" };
    case "stopping":
    case "uploading":
    case "confirming-leave-during-upload":
      return { kind: "upload-goes-on" };
    case "finished":
    case "confirming-held-discard":
      return stage.held ? { kind: "recording-kept" } : { kind: "nothing-held" };
    case "waiting":
    case "opening":
    case "opened":
    case "ready":
    case "discarded":
      return { kind: "nothing-held" };
  }
};

export const stageAfterOpeningLoaded = (stage: RecorderStage, opening: RecorderOpening): RecorderStage =>
  leavingTheRecorder(stage).kind === "nothing-held" ? stageAfterOpening(opening) : stage;

export const loadsAgainOnReturn = ({ kind }: RecorderStage): boolean =>
  kind === "waiting" || kind === "opening" || kind === "opened" || kind === "ready";

export const stageAfterReturn = (stage: RecorderStage, opening: RecorderOpening): RecorderStage => {
  if (!loadsAgainOnReturn(stage) || opening.kind === "unreachable") return stage;
  return stage.kind === "ready" && opening.kind === "ready" ? stage : stageAfterOpening(opening);
};

export const swipeMayLeave = (stage: RecorderStage): boolean => {
  const leaving = leavingTheRecorder(stage);
  return leaving.kind !== "stop-and-discard" && leaving.kind !== "upload-goes-on";
};

export const recorderHoldsSomething = (stage: RecorderStage): boolean => leavingTheRecorder(stage).kind !== "nothing-held";

export const afterStartOnceLeft = (
  started: Result<void, RecorderFailure>,
): Extract<LeavingTheRecorder, { kind: "stop-and-discard" | "nothing-held" }> =>
  started.ok ? { kind: "stop-and-discard" } : { kind: "nothing-held" };

export type AfterStopped =
  | { readonly kind: "upload"; readonly recording: Recording }
  | { readonly kind: "clean-up"; readonly failure: Extract<RecorderFailure, "unavailable"> };

export const afterStopped = (
  stopped: Result<Recording, Extract<RecorderFailure, "unavailable">>,
  meanwhile: "carried-on" | "given-up",
): AfterStopped => {
  if (!stopped.ok) return { kind: "clean-up", failure: stopped.error };
  const clearedMeanwhile = meanwhile === "given-up" && stopped.value.sizeBytes === 0;
  return clearedMeanwhile ? { kind: "clean-up", failure: "unavailable" } : { kind: "upload", recording: stopped.value };
};

export type AfterStopFailed =
  | { readonly fate: "nothing-recorded"; readonly stage: RecorderStage }
  | { readonly fate: "thrown-away" };

export const afterStopFailed = (failure: RecorderFailure, screen: "on-screen" | "left"): AfterStopFailed =>
  screen === "on-screen" ? { fate: "nothing-recorded", stage: stageAfterRecorderFailed(failure) } : { fate: "thrown-away" };
