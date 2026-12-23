import {
  daysBetween,
  formatWeekdayDayAndTime,
  localDateOf,
  type AgendaMeeting,
  type AgendaView,
  type HouseholdView,
  type ImportantDateKind,
  type Language,
  type MeetingErrors,
  type MeetingId,
  type MeetingView,
  type MemberId,
  type Result,
  type TimeZone,
} from "@kin/shared";
import { importantDatesComingUp, screenAfterLoading, topicsToPreview, type LoadAgendaError } from "../agenda/core";
import { isRecorded, isSummarized, type RecordedMeeting } from "../meetings/core";
import type { GetMeetingError } from "../recording/core";
import type { RequestFailure } from "../session/core";
import type { ChipTone } from "../ui/colourRoles";
import { memberColourOf } from "../ui/core";

export type StartMeetingError = MeetingErrors["start"] | RequestFailure;

export type MeetingStartNotice =
  | { readonly kind: "recorded"; readonly meeting: RecordedMeeting }
  | { readonly kind: "too-many-meetings-today" }
  | { readonly kind: "unreachable" };

export type MeetingStartShown =
  | { readonly kind: "needs-consent"; readonly meetingId: MeetingId }
  | { readonly kind: "started"; readonly meetingId: MeetingId }
  | MeetingStartNotice;

const meetingShown = (meeting: MeetingView): MeetingStartShown => {
  if (isRecorded(meeting)) return { kind: "recorded", meeting };
  return meeting.consent ? { kind: "started", meetingId: meeting.id } : { kind: "needs-consent", meetingId: meeting.id };
};

type HomeMeetings = {
  readonly agendaMeeting: AgendaMeeting | undefined;
  readonly start: MeetingStartShown | undefined;
};

type MeetingUnderWay = { readonly meetingId: MeetingId; readonly consented: boolean };

const meetingUnderWay = ({ agendaMeeting, start }: HomeMeetings): MeetingUnderWay | undefined => {
  const inAgenda = agendaMeeting?.kind === "in-progress" ? agendaMeeting : undefined;
  if (start?.kind === "needs-consent" || start?.kind === "started") {
    const consentedInAgenda = inAgenda?.meetingId === start.meetingId && inAgenda.consented;
    return { meetingId: start.meetingId, consented: start.kind === "started" || consentedInAgenda };
  }
  const recordedSince = start?.kind === "recorded" && start.meeting.id === inAgenda?.meetingId;
  return recordedSince ? undefined : inAgenda;
};

const noticeAfterStart = (start: MeetingStartShown | undefined): MeetingStartNotice | undefined =>
  start?.kind === "needs-consent" || start?.kind === "started" ? undefined : start;

export type LeadingAction =
  | { readonly kind: "start-meeting"; readonly notice?: MeetingStartNotice | undefined }
  | { readonly kind: "agree-to-recording"; readonly meetingId: MeetingId }
  | { readonly kind: "record"; readonly meetingId: MeetingId };

export const leadingAction = (home: HomeMeetings): LeadingAction => {
  const underWay = meetingUnderWay(home);
  if (!underWay) return { kind: "start-meeting", notice: noticeAfterStart(home.start) };
  return { kind: underWay.consented ? "record" : "agree-to-recording", meetingId: underWay.meetingId };
};

export const meetingToFollow = (home: HomeMeetings): MeetingId | undefined => {
  const underWay = meetingUnderWay(home);
  if (underWay) return underWay.meetingId;
  const { start } = home;
  return start?.kind === "recorded" && !isSummarized(start.meeting.status) ? start.meeting.id : undefined;
};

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
  readonly importantDateSoon?: ImportantDateKind;
};

const calendarDaysBetween = (from: Date, to: Date, timeZone: TimeZone) =>
  daysBetween(localDateOf(from, timeZone), localDateOf(to, timeZone));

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
    ? formatWeekdayDayAndTime(new Date(meeting.startsAt), meeting.timeZone, language)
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
    importantDateSoon: soonest?.importantDate.kind,
  };
};

export type HomeAgendaLoad = { readonly kind: "show"; readonly agenda: AgendaView } | { readonly kind: "keep-shown" };

export const homeAgendaAfterLoading = (result: Result<AgendaView, LoadAgendaError>): HomeAgendaLoad => {
  const screen = screenAfterLoading(result);
  return screen?.kind === "loaded" ? { kind: "show", agenda: screen.agenda } : { kind: "keep-shown" };
};
