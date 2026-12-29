import {
  isRecordedStatus,
  MAX_AUDIO_BYTES,
  type MeetingErrors,
  type MeetingView,
  type MemberId,
  type RecordingMemberError,
  type Result,
  type UploadSlotView,
} from "@lovekeep/shared";
import { heldElsewhereIn, type HeldElsewhere } from "../meetings/held-elsewhere";
import type { RequestFailure } from "../session/core";

export type GetMeetingError = MeetingErrors["get"] | RequestFailure;
export type RequestUploadSlotError = MeetingErrors["requestUploadSlot"] | RequestFailure;
export type DiscardRecordingError = MeetingErrors["discardRecording"] | RequestFailure;
export type ConfirmUploadError = MeetingErrors["confirmUpload"] | RequestFailure;

export type Recording = {
  readonly uri: string;
  readonly sizeBytes: number;
};

export type RecorderFailure = "microphone-denied" | "unavailable";
export type PutOutcome = "stored" | "slot-refused" | "unreachable";

export type UploadEnd =
  | { readonly kind: "uploaded"; readonly meeting: MeetingView }
  | { readonly kind: "already-uploaded" }
  | { readonly kind: "nothing-recorded" }
  | { readonly kind: "too-large" }
  | { readonly kind: "consent-needed" }
  | { readonly kind: "too-many-meetings-today" }
  | { readonly kind: "no-entitlement" }
  | { readonly kind: "meeting-not-found" }
  | { readonly kind: "meeting-over" }
  | { readonly kind: "unreachable" };

export type UploadStep =
  | { readonly kind: "request-slot"; readonly attempt: number; readonly isFollowUp?: boolean }
  | { readonly kind: "put"; readonly slot: UploadSlotView; readonly attempt: number }
  | { readonly kind: "confirm"; readonly attempt: number }
  | { readonly kind: "done"; readonly end: UploadEnd }
  | { readonly kind: "session-ended" };

export type FinishedStep = Extract<UploadStep, { kind: "done" | "session-ended" }>;

export const isFinished = (step: UploadStep): step is FinishedStep =>
  step.kind === "done" || step.kind === "session-ended";

export type UploadProgress = { readonly step: UploadStep; readonly slotToFollow: number };

export const withStep = ({ slotToFollow }: UploadProgress, step: UploadStep): UploadProgress => ({
  step,
  slotToFollow: step.kind === "put" ? step.slot.slotNumber : slotToFollow,
});

export type SlotAnswer = {
  readonly result: Result<UploadSlotView, RequestUploadSlotError>;
  readonly isFollowUp: boolean;
};

const SLOT_ATTEMPTS = 2;
const MOST_SLOT_REQUESTS = 5;

export const asksForASlotAgain = (answer: Result<UploadSlotView, RequestUploadSlotError>, asked: number): boolean =>
  !answer.ok && answer.error === "upload-slot-changed" && asked < MOST_SLOT_REQUESTS;

const done = (end: UploadEnd): UploadStep => ({ kind: "done", end });
const doneAs = (kind: Exclude<UploadEnd["kind"], "uploaded">): UploadStep => done({ kind });

export const beforeUpload = (recording: Recording): UploadStep => {
  if (recording.sizeBytes === 0) return doneAs("nothing-recorded");
  if (recording.sizeBytes > MAX_AUDIO_BYTES) return doneAs("too-large");
  return { kind: "request-slot", attempt: 1 };
};

export type UploadOutcome = UploadEnd | { readonly kind: "session-ended" };

const outcomeAfterRecordingMemberError = (
  error: RequestFailure | MeetingErrors["get"] | RecordingMemberError | "recording-discarded" | "upload-slot-changed",
): UploadOutcome => {
  switch (error) {
    case "consent-missing":
    case "not-recording-member":
    case "not-recording-phone":
      return { kind: "consent-needed" };
    case "meeting-not-found":
      return { kind: "meeting-not-found" };
    case "recording-discarded":
      return { kind: "meeting-over" };
    case "unreachable":
    case "upload-slot-changed":
      return { kind: "unreachable" };
    case "signed-out":
    case "household-not-set-up":
      return { kind: "session-ended" };
  }
};

const stepAfter = (outcome: UploadOutcome): UploadStep => (outcome.kind === "session-ended" ? outcome : done(outcome));

const afterSlot = (result: Result<UploadSlotView, RequestUploadSlotError>, attempt: number): UploadStep => {
  if (result.ok) return { kind: "put", slot: result.value, attempt };
  switch (result.error) {
    case "meeting-not-in-progress":
      return { kind: "confirm", attempt };
    case "too-many-meetings-today":
    case "no-entitlement":
      return doneAs(result.error);
    default:
      return stepAfter(outcomeAfterRecordingMemberError(result.error));
  }
};

const losesTheRecording = (step: UploadStep) => step.kind === "done" && recordingFateAfter(step.end) === "thrown-away";

const afterFollowUpSlot = (result: SlotAnswer["result"], attempt: number): UploadStep => {
  const step = afterSlot(result, attempt);
  return losesTheRecording(step) ? doneAs("unreachable") : step;
};

export const afterSlotAnswer = (
  { result, isFollowUp }: SlotAnswer,
  asked: Omit<Extract<UploadStep, { kind: "request-slot" }>, "kind">,
): UploadStep => (isFollowUp || asked.isFollowUp ? afterFollowUpSlot : afterSlot)(result, asked.attempt);

const sendAgain = (attempt: number, isFollowUp: boolean): UploadStep =>
  attempt < SLOT_ATTEMPTS ? { kind: "request-slot", attempt: attempt + 1, isFollowUp } : doneAs("unreachable");

export const afterPut = (outcome: PutOutcome, attempt: number): UploadStep => {
  switch (outcome) {
    case "stored":
      return { kind: "confirm", attempt };
    case "slot-refused":
      return sendAgain(attempt, false);
    case "unreachable":
      return doneAs("unreachable");
  }
};

export const afterConfirm = (result: Result<MeetingView, ConfirmUploadError>, attempt: number): UploadStep => {
  if (result.ok) return done({ kind: "uploaded", meeting: result.value });
  switch (result.error) {
    case "audio-too-large":
      return doneAs("too-large");
    case "audio-not-uploaded":
      return sendAgain(attempt, true);
    case "no-entitlement":
      return doneAs(result.error);
    default:
      return stepAfter(outcomeAfterRecordingMemberError(result.error));
  }
};

export type RecordingStart =
  | { readonly kind: "may-record"; readonly slotNumber: number }
  | { readonly kind: "refused"; readonly end: UploadEnd }
  | { readonly kind: "session-ended" };

const startAfter = (outcome: UploadOutcome): RecordingStart =>
  outcome.kind === "session-ended" ? outcome : { kind: "refused", end: outcome };

export const recordingStartAfterSlot = (result: Result<UploadSlotView, RequestUploadSlotError>): RecordingStart => {
  if (result.ok) return { kind: "may-record", slotNumber: result.value.slotNumber };
  switch (result.error) {
    case "meeting-not-in-progress":
      return { kind: "refused", end: { kind: "already-uploaded" } };
    case "too-many-meetings-today":
    case "no-entitlement":
      return { kind: "refused", end: { kind: result.error } };
    default:
      return startAfter(outcomeAfterRecordingMemberError(result.error));
  }
};

const keepsRecordingAfter = (end: UploadEnd): boolean => canTryAgainAfter(end) || end.kind === "no-entitlement";

export type RecordingFate = "held" | "with-lovekeep" | "nothing-recorded" | "thrown-away";

export const recordingFateAfter = (outcome: UploadOutcome): RecordingFate => {
  switch (outcome.kind) {
    case "uploaded":
    case "already-uploaded":
      return "with-lovekeep";
    case "nothing-recorded":
      return "nothing-recorded";
    case "session-ended":
      return "thrown-away";
    default:
      return keepsRecordingAfter(outcome) ? "held" : "thrown-away";
  }
};

export type AfterUploadEnded =
  | { readonly kind: "keep"; readonly end: UploadEnd }
  | { readonly kind: "remove"; readonly fate: Exclude<RecordingFate, "held"> };

export const afterUploadEnded = (outcome: UploadOutcome, sessionHeld: boolean): AfterUploadEnded => {
  const fate = recordingFateAfter(outcome);
  if (fate !== "held") return { kind: "remove", fate };
  return outcome.kind === "session-ended" || !sessionHeld ? { kind: "remove", fate: "thrown-away" } : { kind: "keep", end: outcome };
};

export const discardsRecording = (outcome: UploadOutcome): boolean => recordingFateAfter(outcome) !== "held";

export const slotUrlIsSafe = (url: string, build: { readonly development: boolean }): boolean => {
  const protocol = URL.parse(url)?.protocol;
  return protocol === "https:" || (build.development && protocol === "http:");
};

export type RecorderOpening =
  | { readonly kind: "ready"; readonly recordingMember: string; readonly uploadSlotNumber?: number }
  | { readonly kind: "needs-consent" }
  | { readonly kind: "held-elsewhere"; readonly held: HeldElsewhere }
  | { readonly kind: "ended" }
  | { readonly kind: "uploaded" }
  | { readonly kind: "meeting-not-found" }
  | { readonly kind: "unreachable" };

const openingAfterFailedGet = (error: GetMeetingError): RecorderOpening | undefined => {
  switch (error) {
    case "meeting-not-found":
      return { kind: "meeting-not-found" };
    case "unreachable":
      return { kind: "unreachable" };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};

const youRecordingIn = ({ consent }: MeetingView, you: MemberId) =>
  consent?.recordingMemberId === you ? consent.members.find((member) => member.id === you) : undefined;

const openingOf = (meeting: MeetingView, you: MemberId): RecorderOpening => {
  if (isRecordedStatus(meeting.status)) return { kind: "uploaded" };
  if (meeting.status === "ended") return { kind: "ended" };
  const held = heldElsewhereIn(meeting);
  if (held) return { kind: "held-elsewhere", held };
  const recordingMember = youRecordingIn(meeting, you);
  if (!recordingMember) return { kind: "needs-consent" };
  const { uploadSlotNumber } = meeting;
  return { kind: "ready", recordingMember: recordingMember.name, ...(uploadSlotNumber === undefined ? {} : { uploadSlotNumber }) };
};

export const recorderOpening = (
  result: Result<MeetingView, GetMeetingError>,
  you: MemberId,
): RecorderOpening | undefined => (result.ok ? openingOf(result.value, you) : openingAfterFailedGet(result.error));

export type UploadEndMessage =
  | "record.uploaded"
  | "record.nothingRecorded"
  | "record.tooLarge"
  | "record.consentNeeded"
  | "record.tooManyMeetingsToday"
  | "record.noEntitlement"
  | "consent.meetingNotFound"
  | "consent.meetingNotInProgress"
  | "common.unreachable";

const UPLOAD_END_MESSAGES: Readonly<Record<UploadEnd["kind"], UploadEndMessage>> = {
  uploaded: "record.uploaded",
  "already-uploaded": "record.uploaded",
  "nothing-recorded": "record.nothingRecorded",
  "too-large": "record.tooLarge",
  "consent-needed": "record.consentNeeded",
  "too-many-meetings-today": "record.tooManyMeetingsToday",
  "no-entitlement": "record.noEntitlement",
  "meeting-not-found": "consent.meetingNotFound",
  "meeting-over": "consent.meetingNotInProgress",
  unreachable: "common.unreachable",
};

export const uploadEndMessage = (end: UploadEnd): UploadEndMessage => UPLOAD_END_MESSAGES[end.kind];

export const canRecordAgainAfter = (end: UploadEnd): boolean => end.kind === "nothing-recorded";
export const canTryAgainAfter = (end: UploadEnd): boolean => end.kind === "unreachable";

export const noticeToneOf = (end: Pick<UploadEnd, "kind">): "info" | "error" =>
  end.kind === "uploaded" ? "info" : "error";

const twoDigits = (value: number) => String(value).padStart(2, "0");

export const elapsedClock = (elapsedMs: number): string => {
  const seconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const clock = `${twoDigits(minutes)}:${twoDigits(seconds % 60)}`;
  return hours > 0 ? `${hours}:${clock}` : clock;
};
