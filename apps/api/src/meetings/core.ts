import {
  err,
  ok,
  type Result,
  isRecordedStatus,
  keepsAudioAfter,
  LONGEST_MEETING_SECONDS,
  MAX_AUDIO_BYTES,
  MAX_PROCESSING_ATTEMPTS,
  MeetingStatus,
  OPEN_SLOT_ENDS_AFTER_MS,
  PAST_MEETINGS_PAGE_SIZE,
  UPLOAD_SLOT_LIFETIME_MS,
  MAX_MEETINGS_PER_DAY,
  type ConsentView,
  type HouseholdId,
  type JsonValue,
  type MeetingErrors,
  type MeetingId,
  type MeetingLookupError,
  type MeetingView,
  type MemberId,
  type OtherPhoneError,
  type PastMeetings,
  type PhoneId,
  type ProcessingFailureReason,
  type RecordingMemberError,
} from "@lovekeep/shared";
import type { HeldAudio, HouseholdAudio, MeetingSlot } from "../audio/meeting-audio";
import { mayProcessNewMeeting, statusesBarringAnother, type SubscriptionStatus } from "../entitlements/core";
import type { Job } from "../work-queue/job";
import { heldOn, heldOnViewFor, isTheHoldersOwnPhone, leavesOutTheHoldersId, type MeetingPhone } from "./held-on";

export type ConsentingMember = {
  readonly id: MemberId;
  readonly name: string;
};

export type Consent = {
  readonly givenAt: Date;
  readonly recordingMemberId: MemberId;
  readonly members: readonly ConsentingMember[];
};

export type Meeting = {
  readonly id: MeetingId;
  readonly householdId: HouseholdId;
  readonly status: MeetingStatus;
  readonly startedAt: Date;
  readonly startedOn?: MeetingPhone;
  readonly consent?: Consent;
  readonly uploadSlotUntil?: Date;
  readonly uploadSlotNumber?: number;
  readonly uploadRecordingNumber?: number;
  readonly recordingDiscarded?: true;
  readonly failureReason?: ProcessingFailureReason;
  readonly processingLeaseUntil?: Date;
  readonly processingAttempts?: number;
};

export type ConsentedMeeting = Meeting & { readonly consent: Consent };

export type Reveal = {
  readonly memberId: MemberId;
  readonly givenAt: Date;
};

export const revealWithConsent = ({ recordingMemberId, givenAt }: Consent): Reveal => ({ memberId: recordingMemberId, givenAt });

const laterOf = (a: Reveal | undefined, b: Reveal) => (a && a.givenAt >= b.givenAt ? a : b);

export const latestRevealOfEach = (reveals: readonly Reveal[]): readonly Reveal[] =>
  [...new Set(reveals.map(({ memberId }) => memberId))]
    .toSorted()
    .flatMap((memberId) => reveals.filter((reveal) => reveal.memberId === memberId).reduce<Reveal | undefined>(laterOf, undefined) ?? []);

export const hasConsent = (meeting: Meeting): meeting is ConsentedMeeting => meeting.consent !== undefined;

const isInProgress = (meeting: Meeting) => meeting.status === "in-progress";

export const awaitsRecording = (meeting: Meeting) =>
  isInProgress(meeting) || (meeting.status === "ended" && hasConsent(meeting) && !meeting.recordingDiscarded);

export const countsTowardsTheDailyLimit = (meeting: Meeting) => hasConsent(meeting) && !meeting.recordingDiscarded;

const uploadSlotIsOpen = ({ uploadSlotUntil }: Meeting, now: Date) => uploadSlotUntil !== undefined && uploadSlotUntil > now;

export const uploadsStopDelayingCutoff = (now: Date) => new Date(now.getTime() - OPEN_SLOT_ENDS_AFTER_MS);

const uploadDelaysTheEnd = (meeting: Meeting, now: Date) =>
  uploadSlotIsOpen(meeting, now) && meeting.startedAt > uploadsStopDelayingCutoff(now);

export const mayEnd = (meeting: Meeting, now: Date, unusedSlot?: number) =>
  isInProgress(meeting) && (!uploadDelaysTheEnd(meeting, now) || uploadSlotOf(meeting).slotNumber === unusedSlot);

export const slotLeftUnused = (meeting: Meeting, phone: MeetingPhone, saidToBeUnused: number | undefined): number | undefined =>
  isTheHoldersOwnPhone(meeting, phone) && uploadSlotOf(meeting).slotNumber === saidToBeUnused ? saidToBeUnused : undefined;

export type NextUploadSlot = {
  readonly until: Date | undefined;
  readonly recordingNumber: number;
  readonly startersPhoneId?: PhoneId;
};
export type UploadSlotChange = NextUploadSlot & { readonly heldNumber: number };

export const uploadSlotOf = ({ householdId, id, uploadSlotNumber = 0 }: Meeting) => ({
  householdId,
  meetingId: id,
  slotNumber: uploadSlotNumber,
});

const recordingNumberOf = (meeting: Meeting) => meeting.uploadRecordingNumber ?? uploadSlotOf(meeting).slotNumber;

const recordingNumberOfNextSlot = (meeting: Meeting, named: number | undefined) => {
  const { slotNumber } = uploadSlotOf(meeting);
  return named === undefined || named > slotNumber ? slotNumber + 1 : Math.max(named, recordingNumberOf(meeting));
};

export const closedUploadSlot = (meeting: Meeting): NextUploadSlot => ({ until: undefined, recordingNumber: recordingNumberOf(meeting) });

export const holdsUploadSlot = (meeting: Meeting, slotNumber: number) =>
  awaitsRecording(meeting) && uploadSlotOf(meeting).slotNumber === slotNumber;

const withoutUploadSlot = ({ uploadSlotUntil: _closed, ...meeting }: Meeting): Meeting => meeting;

const withStartersPhone = (meeting: Meeting, startersPhoneId: PhoneId | undefined): Meeting =>
  startersPhoneId && meeting.startedOn && !meeting.startedOn.phoneId
    ? { ...meeting, startedOn: { ...meeting.startedOn, phoneId: startersPhoneId } }
    : meeting;

export const withNextUploadSlot = (meeting: Meeting, { until, recordingNumber, startersPhoneId }: NextUploadSlot): Meeting => ({
  ...withStartersPhone(withoutUploadSlot(meeting), startersPhoneId),
  uploadSlotNumber: uploadSlotOf(meeting).slotNumber + 1,
  uploadRecordingNumber: recordingNumber,
  ...(until ? { uploadSlotUntil: until } : {}),
});

const withoutPhoneId = ({ startedOn, ...meeting }: Meeting): Meeting =>
  startedOn ? { ...meeting, startedOn: { memberId: startedOn.memberId } } : meeting;

export const uploaded = (meeting: Meeting): Meeting => ({
  ...withoutPhoneId(withoutUploadSlot(meeting)),
  status: "uploaded",
});

export const withRecordingDiscarded = (meeting: Meeting): Meeting => ({
  ...withoutPhoneId(withoutUploadSlot(meeting)),
  uploadSlotNumber: uploadSlotOf(meeting).slotNumber + 1,
  status: "ended",
  recordingDiscarded: true,
});

const ENDS_AFTER_MS = LONGEST_MEETING_SECONDS * 1000;

export const isOverdue = (meeting: Meeting, now: Date) =>
  mayEnd(meeting, now) && now.getTime() - meeting.startedAt.getTime() >= ENDS_AFTER_MS;

export const ended = (meeting: Meeting): Meeting => ({ ...meeting, status: "ended" });

export type MeetingEnding =
  | { readonly kind: "end" }
  | { readonly kind: "answer-as-is" }
  | { readonly kind: "refused"; readonly reason: Exclude<MeetingErrors["end"], MeetingLookupError> };

export const decideEnding = (meeting: Meeting, now: Date, unusedSlot?: number): MeetingEnding => {
  if (meeting.status === "ended") return { kind: "answer-as-is" };
  if (!isInProgress(meeting)) return { kind: "refused", reason: "meeting-not-in-progress" };
  return mayEnd(meeting, now, unusedSlot) ? { kind: "end" } : { kind: "refused", reason: "recording-under-way" };
};

export const endedIfOverdue = (meeting: Meeting, now: Date): Meeting => (isOverdue(meeting, now) ? ended(meeting) : meeting);

export type ProcessingEnd =
  | { readonly status: "summarized" }
  | { readonly status: "failed"; readonly reason: ProcessingFailureReason };

const A_DAY_MS = 24 * 60 * 60_000;

export type StartWindow = { readonly since: Date; readonly upTo?: Date };

export const dailyMeetingsWindow = (now: Date): StartWindow => ({ since: new Date(now.getTime() - A_DAY_MS) });

export const dailyMeetingsWindowUpTo = (meeting: Meeting, now: Date): StartWindow => ({
  ...dailyMeetingsWindow(now),
  upTo: meeting.startedAt,
});

const beyondTheDailyLimit = (meetingsCountedInADayWithThisOne: number) =>
  meetingsCountedInADayWithThisOne > MAX_MEETINGS_PER_DAY;

const otherPhoneRefusal = (meeting: Meeting, phone: MeetingPhone): OtherPhoneError | undefined => {
  switch (heldOn(meeting, phone)) {
    case "partners-phone":
      return "on-partners-phone";
    case "your-other-phone":
      return "on-your-other-phone";
    default:
      return undefined;
  }
};

export type MeetingStart =
  | { readonly kind: "start"; readonly meeting: Meeting }
  | { readonly kind: "join"; readonly meeting: Meeting }
  | { readonly kind: "refused"; readonly reason: Exclude<MeetingErrors["start"], "household-not-set-up"> };

export const startUnscheduledMeeting = (input: {
  readonly inProgress: Meeting | undefined;
  readonly otherMeetingsCountedInADay: number;
  readonly id: MeetingId;
  readonly householdId: HouseholdId;
  readonly startedOn: MeetingPhone;
  readonly now: Date;
}): MeetingStart => {
  const elsewhere = input.inProgress && otherPhoneRefusal(input.inProgress, input.startedOn);
  if (elsewhere) return { kind: "refused", reason: elsewhere };
  if (input.inProgress) return { kind: "join", meeting: input.inProgress };
  if (beyondTheDailyLimit(input.otherMeetingsCountedInADay + 1)) {
    return { kind: "refused", reason: "too-many-meetings-today" };
  }
  return {
    kind: "start",
    meeting: {
      id: input.id,
      householdId: input.householdId,
      status: "in-progress",
      startedAt: input.now,
      startedOn: input.startedOn,
    },
  };
};

export type ConsentRecording =
  | { readonly kind: "record"; readonly consent: Consent; readonly startersPhoneId?: PhoneId }
  | { readonly kind: "already-recorded"; readonly consent: Consent }
  | { readonly kind: "refused"; readonly reason: Exclude<MeetingErrors["recordConsent"], MeetingLookupError> };

const startersPhoneIdFrom = ({ startedOn }: Meeting, { memberId, phoneId }: MeetingPhone) =>
  phoneId && startedOn?.memberId === memberId && !startedOn.phoneId ? { startersPhoneId: phoneId } : {};

export const withConsent = (meeting: Meeting, consent: Consent, startersPhoneId?: PhoneId): Meeting => ({
  ...withStartersPhone(meeting, startersPhoneId),
  consent,
});

export const recordConsent = (input: {
  readonly meeting: Meeting;
  readonly members: readonly ConsentingMember[];
  readonly phone: MeetingPhone;
  readonly now: Date;
}): ConsentRecording => {
  const elsewhere = otherPhoneRefusal(input.meeting, input.phone);
  if (elsewhere) return { kind: "refused", reason: isInProgress(input.meeting) ? elsewhere : "meeting-not-in-progress" };
  if (input.meeting.consent) return { kind: "already-recorded", consent: input.meeting.consent };
  if (!isInProgress(input.meeting)) return { kind: "refused", reason: "meeting-not-in-progress" };
  return {
    kind: "record",
    consent: {
      givenAt: input.now,
      recordingMemberId: input.phone.memberId,
      members: input.members.map(({ id, name }) => ({ id, name })),
    },
    ...startersPhoneIdFrom(input.meeting, input.phone),
  };
};

export const decideReveal = (meeting: Meeting, memberId: MemberId, now: Date): Result<Reveal, "meeting-not-in-progress"> =>
  isInProgress(meeting) ? ok({ memberId, givenAt: now }) : err("meeting-not-in-progress");

const recordingPhoneRefusal = (meeting: Meeting, phone: MeetingPhone): RecordingMemberError | undefined => {
  if (!meeting.consent) return "consent-missing";
  switch (heldOn(meeting, phone)) {
    case "partners-phone":
      return "not-recording-member";
    case "your-other-phone":
      return "not-recording-phone";
    default:
      return undefined;
  }
};

type SharedUploadRefusal = RecordingMemberError | "recording-discarded";

const sharedUploadRefusal = (meeting: Meeting, phone: MeetingPhone): SharedUploadRefusal | undefined =>
  recordingPhoneRefusal(meeting, phone) ?? (meeting.recordingDiscarded ? "recording-discarded" : undefined);

export type RecordingDiscarding =
  | { readonly kind: "discard" }
  | { readonly kind: "already-discarded" }
  | { readonly kind: "refused"; readonly reason: Exclude<MeetingErrors["discardRecording"], MeetingLookupError> };

export const decideRecordingDiscard = (meeting: Meeting, phone: MeetingPhone, recordingNumber: number): RecordingDiscarding => {
  const refusal = recordingPhoneRefusal(meeting, phone);
  if (refusal) return { kind: "refused", reason: refusal };
  if (leavesOutTheHoldersId(meeting, phone)) return { kind: "refused", reason: "not-recording-phone" };
  if (meeting.recordingDiscarded) return { kind: "already-discarded" };
  if (!awaitsRecording(meeting)) return { kind: "refused", reason: "meeting-not-in-progress" };
  return recordingNumberOf(meeting) === recordingNumber ? { kind: "discard" } : { kind: "refused", reason: "upload-slot-changed" };
};

const noSlotOpenedYet = (meeting: Meeting) => uploadSlotOf(meeting).slotNumber === 0;

const followsAnotherSlot = (meeting: Meeting, after: number | undefined) => after !== undefined && !holdsUploadSlot(meeting, after);

const mayHoldAnUnconfirmedUpload = (meeting: Meeting, now: Date) =>
  awaitsRecording(meeting) && meeting.uploadSlotUntil !== undefined && meeting.uploadSlotUntil.getTime() + A_DAY_MS > now.getTime();

export type UploadSlotDecision =
  | {
      readonly kind: "issue";
      readonly expiresAt: Date;
      readonly recordingNumber: number;
      readonly startersPhoneId?: PhoneId;
      readonly clearsUploadsUpTo: readonly MeetingSlot[];
    }
  | {
      readonly kind: "refused";
      readonly reason: Exclude<MeetingErrors["requestUploadSlot"], MeetingLookupError>;
    };

export const decideUploadSlot = (input: {
  readonly meeting: Meeting;
  readonly phone: MeetingPhone;
  readonly recording?: number | undefined;
  readonly after?: number | undefined;
  readonly meetingsCountedInADayWithThisOne: number;
  readonly householdMeetings: readonly Meeting[];
  readonly subscription: SubscriptionStatus;
  readonly now: Date;
}): UploadSlotDecision => {
  const { meeting, phone, meetingsCountedInADayWithThisOne, householdMeetings, subscription, now } = input;
  const refusal = sharedUploadRefusal(meeting, phone);
  if (refusal) return { kind: "refused", reason: refusal };
  if (!awaitsRecording(meeting)) return { kind: "refused", reason: "meeting-not-in-progress" };
  if (followsAnotherSlot(meeting, input.after)) return { kind: "refused", reason: "upload-slot-changed" };
  if (beyondTheDailyLimit(meetingsCountedInADayWithThisOne)) return { kind: "refused", reason: "too-many-meetings-today" };
  if (!mayProcessNewMeeting({ meeting, householdMeetings, subscription })) return { kind: "refused", reason: "no-entitlement" };
  return {
    kind: "issue",
    expiresAt: new Date(now.getTime() + UPLOAD_SLOT_LIFETIME_MS),
    recordingNumber: recordingNumberOfNextSlot(meeting, input.recording),
    ...(noSlotOpenedYet(meeting) ? startersPhoneIdFrom(meeting, phone) : {}),
    clearsUploadsUpTo: householdMeetings
      .filter((other) => other.id !== meeting.id && !mayHoldAnUnconfirmedUpload(other, now))
      .map(uploadSlotOf),
  };
};

export const awaitsProcessing = (meeting: Meeting) => meeting.status === "uploaded";

export const isProcessing = (meeting: Meeting) => meeting.status === "processing";

export const isSummarized = (meeting: Meeting) => meeting.status === "summarized";

export const processingUnfinished = (meeting: Meeting) => awaitsProcessing(meeting) || isProcessing(meeting);

export const PROCESSING_LEASE_MS = 60 * 60_000;

export type ProcessingLease = { readonly now: Date; readonly until: Date };

export const processingLease = (now: Date): ProcessingLease => ({
  now,
  until: new Date(now.getTime() + PROCESSING_LEASE_MS),
});

const leaseHasRunOut = (meeting: Meeting, now: Date) =>
  meeting.processingLeaseUntil === undefined || meeting.processingLeaseUntil <= now;

export const isHeldUnder = (meeting: Meeting, lease: ProcessingLease) =>
  isProcessing(meeting) && meeting.processingLeaseUntil?.getTime() === lease.until.getTime();

export const mayClaimForProcessing = (meeting: Meeting, now: Date) =>
  awaitsProcessing(meeting) || (isProcessing(meeting) && leaseHasRunOut(meeting, now));

export { MAX_PROCESSING_ATTEMPTS };

export const attemptsExhausted = (meeting: Meeting) => (meeting.processingAttempts ?? 0) >= MAX_PROCESSING_ATTEMPTS;

export const claimedForProcessing = (meeting: Meeting, lease: ProcessingLease): Meeting => ({
  ...meeting,
  status: "processing",
  processingLeaseUntil: lease.until,
  processingAttempts: (meeting.processingAttempts ?? 0) + 1,
});

export const afterProcessing = (meeting: Meeting, end: ProcessingEnd): Meeting => {
  const { failureReason: _earlierReason, processingLeaseUntil: _endedLease, ...rest } = meeting;
  return end.status === "failed" ? { ...rest, status: "failed", failureReason: end.reason } : { ...rest, status: end.status };
};

const processingJobFor = (meeting: Meeting): Job => ({
  kind: "process-meeting",
  householdId: meeting.householdId,
  meetingId: meeting.id,
});

const jobsAfterUpload = (meeting: Meeting): readonly Job[] => (awaitsProcessing(meeting) ? [processingJobFor(meeting)] : []);

export const retried = (meeting: Meeting): Meeting => {
  const { failureReason: _failedFor, ...rest } = meeting;
  return { ...rest, status: "uploaded" };
};

export const UNCLAIMED_UPLOAD_RECLAIMED_AFTER_MS = 4 * 60 * 60_000;

export const unclaimedUploadCutoff = (now: Date) => new Date(now.getTime() - UNCLAIMED_UPLOAD_RECLAIMED_AFTER_MS);

const uploadUnclaimedTooLong = (meeting: Meeting, now: Date) =>
  awaitsProcessing(meeting) && meeting.startedAt <= unclaimedUploadCutoff(now);

const stalledInProcessing = (meeting: Meeting, now: Date) => isProcessing(meeting) && leaseHasRunOut(meeting, now);

export const processingStalled = (meeting: Meeting, now: Date) =>
  uploadUnclaimedTooLong(meeting, now) || stalledInProcessing(meeting, now);

export const decideProcessingReclaim = (meetings: readonly Meeting[], now: Date): readonly Job[] =>
  meetings.filter((meeting) => processingStalled(meeting, now)).map(processingJobFor);

export type ProcessingRetry =
  | {
      readonly kind: "retry";
      readonly retried: Meeting;
      readonly barredBy: readonly MeetingStatus[];
      readonly jobsToEnqueue: readonly Job[];
    }
  | { readonly kind: "answer-as-is" }
  | { readonly kind: "refused"; readonly reason: Exclude<MeetingErrors["retryProcessing"], MeetingLookupError> };

export const decideRetry = (input: {
  readonly meeting: Meeting;
  readonly householdMeetings: readonly Meeting[];
  readonly subscription: SubscriptionStatus;
}): ProcessingRetry => {
  const { meeting, householdMeetings, subscription } = input;
  if (processingUnfinished(meeting)) return { kind: "answer-as-is" };
  if (meeting.status !== "failed") return { kind: "refused", reason: "meeting-not-failed" };
  if (meeting.failureReason && !keepsAudioAfter(meeting.failureReason)) return { kind: "refused", reason: "audio-gone" };
  if (attemptsExhausted(meeting)) return { kind: "refused", reason: "too-many-attempts" };
  if (!mayProcessNewMeeting({ meeting, householdMeetings, subscription })) return { kind: "refused", reason: "no-entitlement" };
  const uploaded = retried(meeting);
  return {
    kind: "retry",
    retried: uploaded,
    barredBy: statusesBarringAnother(subscription),
    jobsToEnqueue: jobsAfterUpload(uploaded),
  };
};

export type RetryAfterConflict = Exclude<ProcessingRetry, { readonly kind: "retry" }>;

export const decideRetryAfterConflict = (input: Parameters<typeof decideRetry>[0]): RetryAfterConflict => {
  const retry = decideRetry(input);
  return retry.kind === "retry" ? { kind: "answer-as-is" } : retry;
};

export type UploadConfirmation =
  | {
      readonly kind: "mark-uploaded";
      readonly uploaded: Meeting;
      readonly barredBy: readonly MeetingStatus[];
      readonly jobsToEnqueue: readonly Job[];
    }
  | { readonly kind: "already-uploaded"; readonly jobsToEnqueue: readonly Job[] }
  | { readonly kind: "discard-too-large" }
  | { readonly kind: "discard-unentitled" }
  | { readonly kind: "refused"; readonly reason: SharedUploadRefusal | "audio-not-uploaded" };

type StoredUpload = { readonly sizeBytes: number };

const receivedUpload = ({ uploadSlotUntil }: Meeting, stored: StoredUpload | undefined): StoredUpload | undefined =>
  uploadSlotUntil && stored && stored.sizeBytes !== 0 ? stored : undefined;

export const decideUploadConfirmation = (input: {
  readonly meeting: Meeting;
  readonly phone: MeetingPhone;
  readonly stored: StoredUpload | undefined;
  readonly householdMeetings: readonly Meeting[];
  readonly subscription: SubscriptionStatus;
}): UploadConfirmation => {
  const { meeting, phone, stored, householdMeetings, subscription } = input;
  const refusal = sharedUploadRefusal(meeting, phone);
  if (refusal) return { kind: "refused", reason: refusal };
  if (!awaitsRecording(meeting)) return { kind: "already-uploaded", jobsToEnqueue: jobsAfterUpload(meeting) };
  if (!mayProcessNewMeeting({ meeting, householdMeetings, subscription })) return { kind: "discard-unentitled" };
  const received = receivedUpload(meeting, stored);
  if (!received) return { kind: "refused", reason: "audio-not-uploaded" };
  if (received.sizeBytes > MAX_AUDIO_BYTES) return { kind: "discard-too-large" };
  return {
    kind: "mark-uploaded",
    uploaded: uploaded(meeting),
    barredBy: statusesBarringAnother(subscription),
    jobsToEnqueue: jobsAfterUpload(uploaded(meeting)),
  };
};

export type ConfirmationAfterConflict =
  | Extract<UploadConfirmation, { readonly kind: "already-uploaded" }>
  | { readonly kind: "refused"; readonly reason: Exclude<MeetingErrors["confirmUpload"], MeetingLookupError | "audio-too-large"> };

export const decideConfirmationAfterConflict = (
  input: Omit<Parameters<typeof decideUploadConfirmation>[0], "stored">,
): ConfirmationAfterConflict => {
  const confirmation = decideUploadConfirmation({ ...input, stored: undefined });
  if (confirmation.kind === "already-uploaded" || confirmation.kind === "refused") return confirmation;
  return { kind: "refused", reason: "no-entitlement" };
};

export const toConsentView = (consent: Consent): ConsentView => ({
  givenAt: consent.givenAt.toISOString(),
  recordingMemberId: consent.recordingMemberId,
  members: consent.members.map(({ id, name }) => ({ id, name })),
});

export const toMeetingView = (meeting: Meeting): Omit<MeetingView, "heldOn" | "uploadSlotNumber"> => ({
  id: meeting.id,
  status: meeting.status,
  startedAt: meeting.startedAt.toISOString(),
  consent: meeting.consent ? toConsentView(meeting.consent) : null,
  failureReason: meeting.failureReason ?? null,
});

const uploadSlotNumberFor = (meeting: Meeting, phone: MeetingPhone) =>
  awaitsRecording(meeting) && heldOn(meeting, phone) === "this-phone" ? { uploadSlotNumber: uploadSlotOf(meeting).slotNumber } : {};

export const toMeetingViewFor = (
  meeting: Meeting,
  phone: MeetingPhone,
  members: readonly ConsentingMember[],
): MeetingView => ({ ...toMeetingView(meeting), ...heldOnViewFor(meeting, phone, members), ...uploadSlotNumberFor(meeting, phone) });

export type MeetingsPageQuery = {
  readonly statuses: readonly MeetingStatus[];
  readonly before?: Date;
  readonly limit: number;
};

const PAST_STATUSES: readonly MeetingStatus[] = MeetingStatus.options.filter(isRecordedStatus);

export const pastMeetingsQuery = (before: Date | undefined): MeetingsPageQuery => ({
  statuses: PAST_STATUSES,
  ...(before ? { before } : {}),
  limit: PAST_MEETINGS_PAGE_SIZE + 1,
});

export const pastMeetingsPage = (newestFirst: readonly Meeting[]): PastMeetings => {
  const shown = newestFirst.slice(0, PAST_MEETINGS_PAGE_SIZE);
  const last = shown.at(-1);
  return {
    meetings: shown.map(toMeetingView),
    nextBefore: newestFirst.length > PAST_MEETINGS_PAGE_SIZE && last ? last.startedAt.toISOString() : null,
  };
};

export const toMeetingsExport = (meetings: readonly Meeting[], now: Date): JsonValue =>
  meetings.map((meeting) => toMeetingView(endedIfOverdue(meeting, now)));

export type AudioSweep =
  | { readonly kind: "refused"; readonly reason: "every-household-gone" }
  | { readonly kind: "sweep"; readonly gone: readonly HouseholdId[]; readonly existing: readonly HouseholdId[] };

export const decideAudioSweep = (holdingAudio: readonly HouseholdId[], existing: readonly HouseholdId[]): AudioSweep => {
  const gone = holdingAudio.filter((householdId) => !existing.includes(householdId));
  return holdingAudio.length >= 2 && gone.length === holdingAudio.length
    ? { kind: "refused", reason: "every-household-gone" }
    : { kind: "sweep", gone, existing: holdingAudio.filter((householdId) => existing.includes(householdId)) };
};

export const AUDIO_ABANDONED_AFTER_MS = 24 * 60 * 60_000;

export type GoneHouseholdsAudioDecision = "delete" | "leave-kept" | "leave-for-later";

export const decideGoneHouseholdsAudio = ({ holdsKeptAudio, lastWrittenAt }: HouseholdAudio, now: Date): GoneHouseholdsAudioDecision => {
  if (holdsKeptAudio) return "leave-kept";
  return lastWrittenAt.getTime() < now.getTime() - AUDIO_ABANDONED_AFTER_MS ? "delete" : "leave-for-later";
};

const needsAcceptedAudio = (meeting: Meeting) =>
  processingUnfinished(meeting) ||
  (meeting.status === "failed" && (meeting.failureReason === undefined || keepsAudioAfter(meeting.failureReason)));

type SlotOfMeeting = ReturnType<typeof uploadSlotOf>;

export type UnusedAudioDecision =
  | { readonly kind: "none" | "meeting-not-stored" }
  | { readonly kind: "delete-all" | "delete-earlier" | "delete-beside-accepted"; readonly slot: SlotOfMeeting }
  | { readonly kind: "close-slot"; readonly meeting: Meeting; readonly nextSlot: NextUploadSlot };

export const decideUnusedAudio = (meeting: Meeting | undefined, held: readonly HeldAudio[], now: Date): UnusedAudioDecision => {
  if (!meeting) return { kind: "meeting-not-stored" };
  const slot = uploadSlotOf(meeting);
  if (awaitsRecording(meeting)) {
    if (mayHoldAnUnconfirmedUpload(meeting, now)) return { kind: "none" };
    const slotHoldsAudio = held.some(({ slotNumber }) => slotNumber >= slot.slotNumber);
    return slotHoldsAudio ? { kind: "close-slot", meeting, nextSlot: closedUploadSlot(meeting) } : { kind: "delete-earlier", slot };
  }
  if (!needsAcceptedAudio(meeting)) return { kind: "delete-all", slot };
  const holdsOnlyTheAccepted = held.every(({ isKept, slotNumber }) => isKept && slotNumber === slot.slotNumber);
  return holdsOnlyTheAccepted ? { kind: "none" } : { kind: "delete-beside-accepted", slot };
};
