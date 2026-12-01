import {
  DAY_MS,
  localDateOf,
  type AgendaMeeting,
  type AgendaView,
  type HouseholdView,
  type Language,
  type MeetingErrors,
  type MeetingId,
  type MeetingView,
  type MemberId,
  type Result,
  type TimeZone,
} from "@kin/shared";
import { importantDatesComingUp, topicsToPreview, type LoadAgendaError } from "../agenda/core";
import { isUploadedOrLater, type GetMeetingError } from "../recording/core";
import type { RequestFailure } from "../session/core";
import type { ChipTone } from "../ui/colourRoles";
import { memberColourOf } from "../ui/core";

export type StartMeetingError = MeetingErrors["start"] | RequestFailure;

export type MeetingStartShown =
  | { readonly kind: "needs-consent"; readonly meetingId: MeetingId }
  | { readonly kind: "started"; readonly meetingId: MeetingId }
  | { readonly kind: "uploaded" }
  | { readonly kind: "too-many-meetings-today" }
  | { readonly kind: "unreachable" };

const meetingShown = (meeting: MeetingView): MeetingStartShown => {
  if (isUploadedOrLater(meeting.status)) return { kind: "uploaded" };
  return meeting.consent ? { kind: "started", meetingId: meeting.id } : { kind: "needs-consent", meetingId: meeting.id };
};

export const meetingIdShown = (shown: MeetingStartShown | undefined): MeetingId | undefined =>
  shown?.kind === "needs-consent" || shown?.kind === "started" ? shown.meetingId : undefined;

export const afterMeetingLoaded = (result: Result<MeetingView, GetMeetingError>): MeetingStartShown | undefined =>
  result.ok ? meetingShown(result.value) : undefined;

export const afterMeetingStarted = (
  result: Result<MeetingView, StartMeetingError>,
): MeetingStartShown | undefined => {
  if (result.ok) return meetingShown(result.value);
  switch (result.error) {
    case "unreachable":
      return { kind: "unreachable" };
    case "too-many-meetings-today":
      return { kind: "too-many-meetings-today" };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};

export type NextMeetingWhen = {
  readonly key:
    | "home.nextMeetingToday"
    | "home.nextMeetingTomorrow"
    | "home.nextMeetingInDays"
    | "home.meetingUnderWay"
    | "home.noMeetingScheduled";
  readonly values?: { readonly count: number };
};

export type MemberTopicCount = {
  readonly memberId: MemberId;
  readonly name: string;
  readonly tone: ChipTone;
  readonly count: number;
};

export type NextMeetingCard = {
  readonly when: NextMeetingWhen;
  readonly startsAt?: string;
  readonly topicCounts: readonly MemberTopicCount[];
  readonly importantDateSoon?: string;
};

const calendarDaysBetween = (from: Date, to: Date, timeZone: TimeZone) =>
  (Date.parse(localDateOf(to, timeZone)) - Date.parse(localDateOf(from, timeZone))) / DAY_MS;

const whenOf = (meeting: AgendaMeeting, now: Date): NextMeetingWhen => {
  switch (meeting.kind) {
    case "in-progress":
      return { key: "home.meetingUnderWay" };
    case "unscheduled":
      return { key: "home.noMeetingScheduled" };
    case "scheduled": {
      const days = calendarDaysBetween(now, new Date(meeting.startsAt), meeting.timeZone);
      if (days <= 0) return { key: "home.nextMeetingToday" };
      if (days === 1) return { key: "home.nextMeetingTomorrow" };
      return { key: "home.nextMeetingInDays", values: { count: days } };
    }
  }
};

const startsAtOf = (meeting: AgendaMeeting, language: Language) =>
  meeting.kind === "scheduled"
    ? new Intl.DateTimeFormat(language, {
        weekday: "long",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: meeting.timeZone,
      }).format(new Date(meeting.startsAt))
    : undefined;

export const nextMeetingCard = (agenda: AgendaView, household: HouseholdView, now: Date): NextMeetingCard => {
  const topics = topicsToPreview(agenda);
  const [soonest] = [...importantDatesComingUp(agenda)].sort((first, second) => first.on.localeCompare(second.on));
  return {
    when: whenOf(agenda.meeting, now),
    startsAt: startsAtOf(agenda.meeting, household.language),
    topicCounts: household.members.map((member) => ({
      memberId: member.id,
      name: member.name,
      tone: memberColourOf(household, member.id) ?? "neutral",
      count: topics.filter(({ author }) => author === member.id).length,
    })),
    importantDateSoon: soonest?.importantDate.title,
  };
};

export type HomeAgendaLoad =
  | { readonly kind: "show"; readonly agenda: AgendaView }
  | { readonly kind: "keep-shown"; readonly because: "unreachable" | "left-to-session" };

export const homeAgendaAfterLoading = (result: Result<AgendaView, LoadAgendaError>): HomeAgendaLoad => {
  if (result.ok) return { kind: "show", agenda: result.value };
  switch (result.error) {
    case "unreachable":
      return { kind: "keep-shown", because: "unreachable" };
    case "signed-out":
    case "household-not-set-up":
      return { kind: "keep-shown", because: "left-to-session" };
  }
};
