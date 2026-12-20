import {
  formatDayOf,
  type Language,
  type MeetingErrors,
  type MeetingStatus,
  type MeetingView,
  type PastMeetings,
  type Result,
  type SummaryLookupError,
  type TimeZone,
} from "@kin/shared";
import type { RequestFailure } from "../session/core";

export type ListPastMeetingsError = MeetingErrors["listPast"] | RequestFailure;
export type ReadSummaryError = SummaryLookupError | RequestFailure;

export type PastMeetingsShown = {
  readonly kind: "loaded";
  readonly meetings: readonly MeetingView[];
  readonly nextBefore: string | null;
  readonly earlierUnreachable: boolean;
};

export type PastMeetingsScreen = { readonly kind: "unreachable" } | PastMeetingsShown;

type PastMeetingsAnswer = Result<PastMeetings, ListPastMeetingsError>;

type SessionFailure = "signed-out" | "household-not-set-up";

export const isLeftToTheSession = (error: ListPastMeetingsError): error is SessionFailure =>
  error === "signed-out" || error === "household-not-set-up";

export const pastMeetingsAfterLoading = (result: PastMeetingsAnswer): PastMeetingsScreen | undefined => {
  if (result.ok) return { kind: "loaded", ...result.value, earlierUnreachable: false };
  return isLeftToTheSession(result.error) ? undefined : { kind: "unreachable" };
};

export const pastMeetingsWithEarlier = (
  shown: PastMeetingsShown,
  result: PastMeetingsAnswer,
): PastMeetingsShown | undefined => {
  if (result.ok) {
    return {
      kind: "loaded",
      meetings: [...shown.meetings, ...result.value.meetings],
      nextBefore: result.value.nextBefore,
      earlierUnreachable: false,
    };
  }
  return isLeftToTheSession(result.error) ? undefined : { ...shown, earlierUnreachable: true };
};

export type MeetingStatusShown = {
  readonly key: `meetings.statuses.${MeetingStatus}`;
  readonly flagged: boolean;
};

export const meetingStatusShown = (status: MeetingStatus): MeetingStatusShown => ({
  key: `meetings.statuses.${status}`,
  flagged: status === "failed",
});

export const meetingDay = (meeting: Pick<MeetingView, "startedAt">, timeZone: TimeZone, language: Language) =>
  formatDayOf(new Date(meeting.startedAt), timeZone, language);
