import {
  formatDayOf,
  formatWeekdayAndDay,
  type ActionItemOwner,
  type ActionItemView,
  type HouseholdView,
  type Language,
  type MeetingErrors,
  type MeetingId,
  type MemberView,
  type MeetingStatus,
  type MeetingView,
  type PastMeetings,
  type RecordedStatus,
  type Result,
  type SummaryLookupError,
  type TimeZone,
} from "@kin/shared";
import { isUploadedOrLater } from "../recording/core";
import type { RequestFailure } from "../session/core";

export type ListPastMeetingsError = MeetingErrors["listPast"] | RequestFailure;
export type MeetingReadError = SummaryLookupError | RequestFailure;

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

export type RecordedMeetingShown = {
  readonly key: `meetings.recorded.${RecordedStatus}`;
  readonly flagged: boolean;
  readonly summaryId: MeetingId | undefined;
};

export const recordedMeetingShown = (meeting: RecordedMeeting): RecordedMeetingShown => ({
  key: `meetings.recorded.${meeting.status}`,
  flagged: meeting.status === "failed",
  summaryId: isSummarized(meeting.status) ? meeting.id : undefined,
});

export const summaryOf = (meetingId: MeetingId) => ({ pathname: "/summary", params: { meeting: meetingId } }) as const;

export const transcriptOf = (meetingId: MeetingId) =>
  ({ pathname: "/transcript", params: { meeting: meetingId } }) as const;

export const meetingDay = (meeting: Pick<MeetingView, "startedAt">, timeZone: TimeZone, language: Language) =>
  formatDayOf(new Date(meeting.startedAt), timeZone, language);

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
