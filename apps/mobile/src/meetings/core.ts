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

export type PastMeetingsScreen =
  | { readonly kind: "unreachable" }
  | { readonly kind: "loaded"; readonly meetings: readonly MeetingView[] };

export const pastMeetingsAfterLoading = (
  result: Result<PastMeetings, ListPastMeetingsError>,
): PastMeetingsScreen | undefined => {
  if (result.ok) return { kind: "loaded", meetings: result.value.meetings };
  switch (result.error) {
    case "unreachable":
      return { kind: "unreachable" };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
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
