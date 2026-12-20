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

export const opensSummary = (meeting: MeetingView): MeetingId | undefined =>
  meeting.status === "summarized" ? meeting.id : undefined;

export type ReadingScreen<T> =
  | { readonly kind: "unreachable" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "loaded"; readonly value: T };

export const readingAfterLoading = <T>(result: Result<T, ReadSummaryError>): ReadingScreen<T> | undefined => {
  if (result.ok) return { kind: "loaded", value: result.value };
  switch (result.error) {
    case "unreachable":
      return { kind: "unreachable" };
    case "meeting-not-found":
    case "not-summarized":
      return { kind: "unavailable" };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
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
