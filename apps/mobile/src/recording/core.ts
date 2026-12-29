import {
  isRecordedStatus,
  keepsAudioAfter,
  MAX_AUDIO_BYTES,
  type AgendaView,
  type MeetingErrors,
  type MeetingId,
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

type HowUploadEnded =
  | { readonly kind: "uploaded"; readonly meeting: MeetingView }
  | { readonly kind: "already-uploaded" }
  | { readonly kind: "had-already" }
  | { readonly kind: "nothing-recorded" }
  | { readonly kind: "too-large" }
  | { readonly kind: "consent-needed" }
  | { readonly kind: "on-partners-phone" }
  | { readonly kind: "on-your-other-phone" }
  | { readonly kind: "too-many-meetings-today" }
  | { readonly kind: "no-entitlement" }
  | { readonly kind: "meeting-not-found" }
  | { readonly kind: "meeting-over" }
  | { readonly kind: "recording-unusable" }
  | { readonly kind: "not-taken" }
  | { readonly kind: "unreachable" };

export type UploadEnd = HowUploadEnded & { readonly refusedBefore?: true };
export type RecordingAndEnd = { readonly recording: Recording; readonly end: UploadEnd };

export type UploadStep =
  | { readonly kind: "request-slot"; readonly attempt: number }
  | { readonly kind: "put"; readonly slot: UploadSlotView; readonly attempt: number }
  | { readonly kind: "confirm"; readonly attempt: number; readonly sent: boolean }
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
      return { kind: "consent-needed" };
    case "not-recording-member":
      return { kind: "on-partners-phone" };
    case "not-recording-phone":
      return { kind: "on-your-other-phone" };
    case "meeting-not-found":
      return { kind: "meeting-not-found" };
    case "recording-discarded":
      return { kind: "meeting-over" };
    case "upload-slot-changed":
      return { kind: "not-taken" };
    case "unreachable":
      return { kind: "unreachable" };
    case "signed-out":
    case "household-not-set-up":
      return { kind: "session-ended" };
  }
};

const stepAfter = (outcome: UploadOutcome): UploadStep => (outcome.kind === "session-ended" ? outcome : done(outcome));

export const afterSlot = (result: Result<UploadSlotView, RequestUploadSlotError>, attempt: number): UploadStep => {
  if (result.ok) return { kind: "put", slot: result.value, attempt };
  switch (result.error) {
    case "meeting-not-in-progress":
      return { kind: "confirm", attempt, sent: false };
    case "too-many-meetings-today":
    case "no-entitlement":
      return doneAs(result.error);
    default:
      return stepAfter(outcomeAfterRecordingMemberError(result.error));
  }
};

const sendAgain = (attempt: number): UploadStep =>
  attempt < SLOT_ATTEMPTS ? { kind: "request-slot", attempt: attempt + 1 } : doneAs("not-taken");

export const afterPut = (outcome: PutOutcome, attempt: number): UploadStep => {
  switch (outcome) {
    case "stored":
      return { kind: "confirm", attempt, sent: true };
    case "slot-refused":
      return sendAgain(attempt);
    case "unreachable":
      return doneAs("unreachable");
  }
};

const hasUsableRecording = ({ failureReason }: MeetingView): boolean => failureReason === null || keepsAudioAfter(failureReason);

export const afterConfirm = (
  result: Result<MeetingView, ConfirmUploadError>,
  { attempt, sent }: Pick<Extract<UploadStep, { kind: "confirm" }>, "attempt" | "sent">,
): UploadStep => {
  if (result.ok) {
    if (!hasUsableRecording(result.value)) return doneAs("recording-unusable");
    return sent ? done({ kind: "uploaded", meeting: result.value }) : doneAs("had-already");
  }
  switch (result.error) {
    case "audio-too-large":
      return doneAs("too-large");
    case "audio-not-uploaded":
      return sendAgain(attempt);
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

export type RecordingFate = "held" | "with-lovekeep" | "nothing-recorded" | "thrown-away";

type MeetingAfter = "may-be-this-phones-to-end" | "not-this-phones-to-end" | "over";

type UploadEndMeaning = {
  readonly fate: Exclude<RecordingFate, "thrown-away">;
  readonly mayBeSentAgain: boolean;
  readonly meetingAfter: MeetingAfter;
};

const UPLOAD_ENDS = {
  uploaded: { fate: "with-lovekeep", mayBeSentAgain: false, meetingAfter: "over" },
  "already-uploaded": { fate: "with-lovekeep", mayBeSentAgain: false, meetingAfter: "over" },
  "had-already": { fate: "with-lovekeep", mayBeSentAgain: false, meetingAfter: "over" },
  "nothing-recorded": { fate: "nothing-recorded", mayBeSentAgain: false, meetingAfter: "over" },
  "too-large": { fate: "held", mayBeSentAgain: false, meetingAfter: "may-be-this-phones-to-end" },
  "consent-needed": { fate: "held", mayBeSentAgain: true, meetingAfter: "not-this-phones-to-end" },
  "on-partners-phone": { fate: "held", mayBeSentAgain: true, meetingAfter: "not-this-phones-to-end" },
  "on-your-other-phone": { fate: "held", mayBeSentAgain: true, meetingAfter: "not-this-phones-to-end" },
  "too-many-meetings-today": { fate: "held", mayBeSentAgain: true, meetingAfter: "may-be-this-phones-to-end" },
  "no-entitlement": { fate: "held", mayBeSentAgain: true, meetingAfter: "may-be-this-phones-to-end" },
  "meeting-not-found": { fate: "held", mayBeSentAgain: false, meetingAfter: "over" },
  "meeting-over": { fate: "held", mayBeSentAgain: false, meetingAfter: "over" },
  "recording-unusable": { fate: "held", mayBeSentAgain: false, meetingAfter: "over" },
  "not-taken": { fate: "held", mayBeSentAgain: true, meetingAfter: "may-be-this-phones-to-end" },
  unreachable: { fate: "held", mayBeSentAgain: true, meetingAfter: "may-be-this-phones-to-end" },
} as const satisfies Record<UploadEnd["kind"], UploadEndMeaning>;

export const recordingFateAfter = (outcome: UploadOutcome): RecordingFate =>
  outcome.kind === "session-ended" ? "thrown-away" : UPLOAD_ENDS[outcome.kind].fate;

export const mayBeSentAgain = ({ kind }: UploadEnd): boolean => UPLOAD_ENDS[kind].mayBeSentAgain;

const meetingAfter = ({ kind, refusedBefore }: UploadEnd): MeetingAfter => {
  const after = UPLOAD_ENDS[kind].meetingAfter;
  return refusedBefore && after === "may-be-this-phones-to-end" ? "not-this-phones-to-end" : after;
};

const mayBeThisPhonesToEnd = (end: UploadEnd): boolean => meetingAfter(end) === "may-be-this-phones-to-end";
export const isNotToEnd = (end: UploadEnd): boolean => meetingAfter(end) === "not-this-phones-to-end";

export const endOnceNotToEnd = (end: UploadEnd): UploadEnd => (mayBeThisPhonesToEnd(end) ? { ...end, refusedBefore: true } : end);

export const notToEndInLook = (
  looked: Result<MeetingView, GetMeetingError>,
  { hadRecording }: { readonly hadRecording: boolean },
): MeetingId | undefined => {
  if (!looked.ok) return undefined;
  const { id, consent } = looked.value;
  return heldElsewhereIn(looked.value) || (hadRecording && consent === null) ? id : undefined;
};

export const notToEndInAgenda = (agenda: Result<AgendaView, string>): MeetingId | undefined => {
  if (!agenda.ok || agenda.value.meeting.kind !== "in-progress") return undefined;
  return heldElsewhereIn(agenda.value.meeting) && agenda.value.meeting.meetingId;
};

export const endAfterLook = (end: UploadEnd, looked: Result<MeetingView, GetMeetingError>): UploadEnd =>
  notToEndInLook(looked, { hadRecording: true }) ? endOnceNotToEnd(end) : end;

export type HeldDiscard = "ends-the-meeting" | "after-the-meeting" | "from-this-phone-only";
export type DiscardProblem = "meeting-still-going" | "cannot-tell";

export type BeforeDiscarding =
  | { readonly kind: "ask"; readonly discard: HeldDiscard }
  | { readonly kind: "refuse"; readonly problem: DiscardProblem };

const ask = (discard: HeldDiscard): BeforeDiscarding => ({ kind: "ask", discard });
const refuse = (problem: DiscardProblem): BeforeDiscarding => ({ kind: "refuse", problem });

export const discardOnceAsked = (end: UploadEnd): BeforeDiscarding | { readonly kind: "look-at-the-meeting" } =>
  meetingAfter(end) === "over" ? ask("from-this-phone-only") : { kind: "look-at-the-meeting" };

export const discardOnceLooked = (end: UploadEnd, looked: Result<MeetingView, GetMeetingError>): BeforeDiscarding => {
  const endsHere = mayBeThisPhonesToEnd(endAfterLook(end, looked));
  if (!looked.ok) {
    if (looked.error === "meeting-not-found") return ask("from-this-phone-only");
    return endsHere ? ask("ends-the-meeting") : refuse("cannot-tell");
  }
  if (looked.value.status === "in-progress") return endsHere ? ask("ends-the-meeting") : refuse("meeting-still-going");
  return ask(endsHere && hasUsableRecording(looked.value) ? "after-the-meeting" : "from-this-phone-only");
};

export const tellsLovekeepOf = (discard: HeldDiscard): boolean => discard !== "from-this-phone-only";

export const heldDiscardQuestion = (discard: HeldDiscard) =>
  discard === "ends-the-meeting" ? "record.discardQuestion" : "record.discardOverQuestion";

export const discardProblemMessage = (problem: DiscardProblem) =>
  problem === "meeting-still-going" ? "record.discardOnceOver" : "common.unreachable";

export type AfterUploadEnded =
  | { readonly kind: "keep"; readonly end: UploadEnd }
  | { readonly kind: "remove"; readonly fate: Exclude<RecordingFate, "held"> };

export const afterUploadEnded = (
  outcome: UploadOutcome,
  { householdHeld, endedMeanwhile }: { readonly householdHeld: boolean; readonly endedMeanwhile: boolean },
): AfterUploadEnded => {
  const fate = recordingFateAfter(outcome);
  if (fate !== "held") return { kind: "remove", fate };
  const mayKeep = householdHeld && !endedMeanwhile;
  return outcome.kind === "session-ended" || !mayKeep ? { kind: "remove", fate: "thrown-away" } : { kind: "keep", end: outcome };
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
  | "record.hadAlready"
  | "record.recordingUnusable"
  | "record.nothingRecorded"
  | "record.tooLarge"
  | "record.consentNeeded"
  | "record.onPartnersPhone"
  | "record.onYourOtherPhone"
  | "record.notTaken"
  | "record.tooManyMeetingsToday"
  | "record.noEntitlement"
  | "consent.meetingNotFound"
  | "consent.meetingNotInProgress"
  | "common.unreachable";

const UPLOAD_END_MESSAGES: Readonly<Record<UploadEnd["kind"], UploadEndMessage>> = {
  uploaded: "record.uploaded",
  "already-uploaded": "record.uploaded",
  "had-already": "record.hadAlready",
  "recording-unusable": "record.recordingUnusable",
  "nothing-recorded": "record.nothingRecorded",
  "too-large": "record.tooLarge",
  "consent-needed": "record.consentNeeded",
  "on-partners-phone": "record.onPartnersPhone",
  "on-your-other-phone": "record.onYourOtherPhone",
  "not-taken": "record.notTaken",
  "too-many-meetings-today": "record.tooManyMeetingsToday",
  "no-entitlement": "record.noEntitlement",
  "meeting-not-found": "consent.meetingNotFound",
  "meeting-over": "consent.meetingNotInProgress",
  unreachable: "common.unreachable",
};

export const uploadEndMessage = (end: UploadEnd): UploadEndMessage => UPLOAD_END_MESSAGES[end.kind];

export type HeldMessage = UploadEndMessage | "record.meetingNotFound" | "record.anotherWasDiscarded";

const heldMessage = (end: UploadEnd): HeldMessage => {
  switch (end.kind) {
    case "meeting-not-found":
      return "record.meetingNotFound";
    case "meeting-over":
      return "record.anotherWasDiscarded";
    default:
      return uploadEndMessage(end);
  }
};

export const finishedMessage = ({ end, held }: { readonly end: UploadEnd; readonly held?: Recording }): HeldMessage =>
  held ? heldMessage(end) : uploadEndMessage(end);

export const canRecordAgainAfter = (end: UploadEnd): boolean => end.kind === "nothing-recorded";
export const mayStartAgainAfter = (end: UploadEnd): boolean => end.kind === "unreachable" || end.kind === "not-taken";

export const noticeToneOf = (end: Pick<UploadEnd, "kind">): "info" | "error" =>
  end.kind === "uploaded" || end.kind === "had-already" ? "info" : "error";

const twoDigits = (value: number) => String(value).padStart(2, "0");

export const elapsedClock = (elapsedMs: number): string => {
  const seconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const clock = `${twoDigits(minutes)}:${twoDigits(seconds % 60)}`;
  return hours > 0 ? `${hours}:${clock}` : clock;
};
