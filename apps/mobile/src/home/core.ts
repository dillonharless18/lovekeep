import {
  daysBetween,
  formatWeekdayDayAndTime,
  localDateOf,
  type AgendaMeeting,
  type AgendaView,
  type DecisionView,
  type HouseholdView,
  type ImportantDateKind,
  type Language,
  type MeetingErrors,
  type MeetingId,
  type MeetingView,
  type MemberId,
  type PastMeetings,
  type Result,
  type SummaryView,
  type TimeZone,
} from "@kin/shared";
import { soonestDueFirst, type ListedActionItem } from "../action-items/core";
import { importantDatesComingUp, screenAfterLoading, topicsToPreview, type LoadAgendaError } from "../agenda/core";
import {
  isRecorded,
  isSummarized,
  pastMeetingsAfterLoading,
  readingAfterLoading,
  type ListPastMeetingsError,
  type MeetingReadError,
  type PastMeetingsShown,
  type RecordedMeeting,
} from "../meetings/core";
import type { GetMeetingError } from "../recording/core";
import type { RequestFailure } from "../session/core";
import type { ChipTone } from "../ui/colourRoles";
import { memberColourOf } from "../ui/core";

export type StartMeetingError = MeetingErrors["start"] | RequestFailure;

export type MeetingStartNotice = { readonly kind: "too-many-meetings-today" } | { readonly kind: "unreachable" };

export type MeetingStartShown =
  | { readonly kind: "needs-consent"; readonly meetingId: MeetingId }
  | { readonly kind: "started"; readonly meetingId: MeetingId }
  | { readonly kind: "recorded"; readonly meetingId: MeetingId }
  | MeetingStartNotice;

const meetingShown = (meeting: MeetingView): MeetingStartShown => {
  if (isRecorded(meeting)) return { kind: "recorded", meetingId: meeting.id };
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
  const recordedSince = start?.kind === "recorded" && start.meetingId === inAgenda?.meetingId;
  return recordedSince ? undefined : inAgenda;
};

const noticeAfterStart = (start: MeetingStartShown | undefined): MeetingStartNotice | undefined =>
  start?.kind === "too-many-meetings-today" || start?.kind === "unreachable" ? start : undefined;

export type LeadingAction =
  | { readonly kind: "start-meeting"; readonly notice?: MeetingStartNotice | undefined }
  | { readonly kind: "agree-to-recording"; readonly meetingId: MeetingId }
  | { readonly kind: "record"; readonly meetingId: MeetingId };

export const leadingAction = (home: HomeMeetings): LeadingAction => {
  const underWay = meetingUnderWay(home);
  if (!underWay) return { kind: "start-meeting", notice: noticeAfterStart(home.start) };
  return { kind: underWay.consented ? "record" : "agree-to-recording", meetingId: underWay.meetingId };
};

export const meetingToFollow = (home: HomeMeetings): MeetingId | undefined => meetingUnderWay(home)?.meetingId;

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

export const homeMeetingsAfterLoading = (
  result: Result<PastMeetings, ListPastMeetingsError>,
): PastMeetingsShown | undefined => {
  const screen = pastMeetingsAfterLoading(result);
  return screen?.kind === "loaded" ? screen : undefined;
};

export const homeSummaryAfterLoading = (
  result: Result<SummaryView, MeetingReadError> | undefined,
): SummaryView | undefined => {
  const reading = result && readingAfterLoading(result);
  return reading?.kind === "loaded" ? reading.value : undefined;
};

export const newestSummarized = (newestFirst: readonly RecordedMeeting[] | undefined): RecordedMeeting | undefined =>
  newestFirst?.find(({ status }) => isSummarized(status));

const MAX_DECISIONS_ON_HOME = 3;
const MAX_ACTION_ITEMS_ON_HOME = 5;

export type SummarizedMeetingShown = {
  readonly meetingId: MeetingId;
  readonly startedAt: string;
  readonly decisions: readonly DecisionView[] | undefined;
};

export type LastMeetingShown = {
  readonly withoutSummary: RecordedMeeting | undefined;
  readonly summarized: SummarizedMeetingShown | undefined;
};

export type ActionItemsShown = {
  readonly actionItems: readonly ListedActionItem[];
  readonly openCount: number;
  readonly hasMore: boolean;
};

export type HomeSections = {
  readonly lastMeeting: LastMeetingShown | undefined;
  readonly actionItems: ActionItemsShown | undefined;
};

type LoadedForHome = {
  readonly meetings: readonly RecordedMeeting[] | undefined;
  readonly summary: SummaryView | undefined;
  readonly actionItems: readonly ListedActionItem[] | undefined;
};

const actionItemsShown = (listed: readonly ListedActionItem[]): ActionItemsShown | undefined =>
  listed.length === 0
    ? undefined
    : {
        actionItems: soonestDueFirst(listed).slice(0, MAX_ACTION_ITEMS_ON_HOME),
        openCount: listed.filter(({ done }) => !done).length,
        hasMore: listed.length > MAX_ACTION_ITEMS_ON_HOME,
      };

const summarizedMeetingShown = ({ id, startedAt }: RecordedMeeting, summary: SummaryView | undefined) => ({
  meetingId: id,
  startedAt,
  decisions: summary?.meetingId === id ? summary.decisions.slice(0, MAX_DECISIONS_ON_HOME) : undefined,
});

export const homeSections = ({ meetings, summary, actionItems }: LoadedForHome): HomeSections => {
  const newest = meetings?.[0];
  if (!newest) return { lastMeeting: undefined, actionItems: undefined };
  const summarized = newestSummarized(meetings);
  return {
    lastMeeting: {
      withoutSummary: isSummarized(newest.status) ? undefined : newest,
      summarized: summarized && summarizedMeetingShown(summarized, summary),
    },
    actionItems: actionItemsShown(actionItems ?? []),
  };
};
