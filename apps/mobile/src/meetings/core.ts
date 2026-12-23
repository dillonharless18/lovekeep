import {
  formatDateTime,
  formatDayOf,
  formatWeekdayAndDay,
  keepsAudioAfter,
  type ActionItemOwner,
  type ActionItemView,
  type HouseholdView,
  type Language,
  type MeetingErrors,
  type MeetingId,
  type MeetingLookupError,
  type MemberView,
  type MeetingStatus,
  type MeetingView,
  type PastMeetings,
  type ProcessingFailureReason,
  type RecordedStatus,
  type Result,
  type SummaryLookupError,
  type TimeZone,
} from "@kin/shared";
import { withReplaced } from "../lists/core";
import { isUploadedOrLater, type GetMeetingError } from "../recording/core";
import type { RequestFailure } from "../session/core";

export type ListPastMeetingsError = MeetingErrors["listPast"] | RequestFailure;
export type MeetingReadError = SummaryLookupError | RequestFailure;
export type RetryProcessingError = MeetingErrors["retryProcessing"] | RequestFailure;

export type PastMeetingsShown = {
  readonly kind: "loaded";
  readonly meetings: readonly RecordedMeeting[];
  readonly nextBefore: string | null;
  readonly earlierUnreachable: boolean;
};

export type PastMeetingsScreen = { readonly kind: "unreachable" } | PastMeetingsShown;

type PastMeetingsAnswer = Result<PastMeetings, ListPastMeetingsError>;

type SessionFailure = "signed-out" | "household-not-set-up";

export const isLeftToTheSession = (error: ListPastMeetingsError | MeetingReadError): error is SessionFailure =>
  error === "signed-out" || error === "household-not-set-up";

export const pastMeetingsAfterLoading = (result: PastMeetingsAnswer): PastMeetingsScreen | undefined => {
  if (result.ok) {
    const { meetings, nextBefore } = result.value;
    return { kind: "loaded", meetings: meetings.filter(isRecorded), nextBefore, earlierUnreachable: false };
  }
  return isLeftToTheSession(result.error) ? undefined : { kind: "unreachable" };
};

export const pastMeetingsWithEarlier = (
  shown: PastMeetingsShown,
  result: PastMeetingsAnswer,
): PastMeetingsShown | undefined => {
  if (result.ok) {
    return {
      kind: "loaded",
      meetings: [...shown.meetings, ...result.value.meetings.filter(isRecorded)],
      nextBefore: result.value.nextBefore,
      earlierUnreachable: false,
    };
  }
  return isLeftToTheSession(result.error) ? undefined : { ...shown, earlierUnreachable: true };
};

export type RecordedMeeting = MeetingView & { readonly status: RecordedStatus };

export const isRecorded = (meeting: MeetingView): meeting is RecordedMeeting => isUploadedOrLater(meeting.status);

export const isSummarized = (status: MeetingStatus) => status === "summarized";

type FailureReasonKey = `meetings.failures.${ProcessingFailureReason}`;

export type RecordedMeetingShown = {
  readonly key: `meetings.recorded.${RecordedStatus}`;
  readonly rowKey: `meetings.recorded.${RecordedStatus}.label` | FailureReasonKey;
  readonly flagged: boolean;
  readonly summaryId: MeetingId | undefined;
  readonly reasonKey: FailureReasonKey | undefined;
  readonly offersRetry: boolean;
};

const mayRetryAfter = (reason: ProcessingFailureReason | null) =>
  reason === null || (keepsAudioAfter(reason) && reason !== "too-many-attempts");

export const recordedMeetingShown = (meeting: RecordedMeeting): RecordedMeetingShown => {
  const failed = meeting.status === "failed";
  const reason = failed ? meeting.failureReason : null;
  const key = `meetings.recorded.${meeting.status}` as const;
  const reasonKey = reason === null ? undefined : (`meetings.failures.${reason}` as const);
  return {
    key,
    rowKey: reasonKey ?? `${key}.label`,
    flagged: failed,
    summaryId: isSummarized(meeting.status) ? meeting.id : undefined,
    reasonKey,
    offersRetry: failed && mayRetryAfter(reason),
  };
};

export const summaryOf = (meetingId: MeetingId) => ({ pathname: "/summary", params: { meeting: meetingId } }) as const;

export const transcriptOf = (meetingId: MeetingId) =>
  ({ pathname: "/transcript", params: { meeting: meetingId } }) as const;

export const meetingDay = (meeting: Pick<MeetingView, "startedAt">, timeZone: TimeZone, language: Language) =>
  formatDayOf(new Date(meeting.startedAt), timeZone, language);

export const meetingStart = (meeting: Pick<MeetingView, "startedAt">, timeZone: TimeZone, language: Language) =>
  formatDateTime(new Date(meeting.startedAt), { language, timeZone });

export type ReadingScreen<T> =
  | { readonly kind: "unreachable" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "loaded"; readonly value: T };

export const readingAfterLoading = <T>(result: Result<T, MeetingReadError>): ReadingScreen<T> | undefined => {
  if (result.ok) return { kind: "loaded", value: result.value };
  if (isLeftToTheSession(result.error)) return undefined;
  return result.error === "unreachable" ? { kind: "unreachable" } : { kind: "unavailable" };
};

export type OwnerShown =
  | { readonly kind: "member"; readonly member: MemberView }
  | { readonly kind: "speaker"; readonly speaker: string }
  | { readonly kind: "no-one" };

export const ownerShown = (owner: ActionItemOwner | null, household: HouseholdView): OwnerShown => {
  if (owner?.kind === "speaker") return { kind: "speaker", speaker: owner.speaker };
  const member = owner && household.members.find(({ id }) => id === owner.memberId);
  return member ? { kind: "member", member } : { kind: "no-one" };
};

export const dueDay = (item: Pick<ActionItemView, "dueOn">, language: Language): string | undefined =>
  item.dueOn === null ? undefined : formatWeekdayAndDay(item.dueOn, language);

type RetryRefusal = Exclude<MeetingErrors["retryProcessing"], MeetingLookupError | "meeting-not-failed">;
type PermanentRetryRefusal = Extract<RetryRefusal, "too-many-attempts" | "audio-gone">;

export type RetryOutcome =
  | { readonly kind: "retried"; readonly meeting: RecordedMeeting }
  | {
      readonly kind: "refused";
      readonly key: `meetings.retryRefusals.${Exclude<RetryRefusal, PermanentRetryRefusal>}` | "common.unreachable";
    }
  | { readonly kind: "ended"; readonly key: `meetings.retryRefusals.${PermanentRetryRefusal}` }
  | { readonly kind: "reload" };

export const retryOutcome = (result: Result<MeetingView, RetryProcessingError>): RetryOutcome | undefined => {
  if (result.ok) return isRecorded(result.value) ? { kind: "retried", meeting: result.value } : { kind: "reload" };
  switch (result.error) {
    case "no-entitlement":
      return { kind: "refused", key: `meetings.retryRefusals.${result.error}` };
    case "too-many-attempts":
    case "audio-gone":
      return { kind: "ended", key: `meetings.retryRefusals.${result.error}` };
    case "unreachable":
      return { kind: "refused", key: "common.unreachable" };
    case "meeting-not-failed":
    case "meeting-not-found":
      return { kind: "reload" };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};

export const pastMeetingsWithUpdated = (shown: PastMeetingsShown, updated: RecordedMeeting): PastMeetingsShown => ({
  ...shown,
  meetings: withReplaced(shown.meetings, updated),
});

const isKinWorkingOn = ({ status }: RecordedMeeting) => status === "uploaded" || status === "processing";

export const meetingToCheck = (meetings: readonly RecordedMeeting[], checksMade: number): MeetingId | undefined => {
  const waiting = meetings.filter(isKinWorkingOn);
  return waiting.length === 0 ? undefined : waiting[checksMade % waiting.length]?.id;
};

export const pastMeetingsAfterCheck = (
  shown: PastMeetingsShown,
  result: Result<MeetingView, GetMeetingError>,
): PastMeetingsShown => (result.ok && isRecorded(result.value) ? pastMeetingsWithUpdated(shown, result.value) : shown);
