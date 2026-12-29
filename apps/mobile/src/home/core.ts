import {
  daysBetween,
  endsAfter,
  formatWeekdayDayAndTime,
  localDateOf,
  type AgendaMeeting,
  type AgendaView,
  type DecisionView,
  type HouseholdView,
  type ImportantDateKind,
  type Language,
  type MeetingErrors,
  type MeetingHeldOn,
  type MeetingId,
  type MeetingView,
  type MemberId,
  type OtherPhoneError,
  type PastMeetings,
  type Result,
  type SummaryView,
} from "@lovekeep/shared";
import { openCountOf, soonestDueFirst, type ListedActionItem } from "../action-items/core";
import { importantDatesComingUp, screenAfterLoading, topicsToPreview, type LoadAgendaError } from "../agenda/core";
import {
  isSummarized,
  pastMeetingsAfterLoading,
  readingAfterLoading,
  type ListPastMeetingsError,
  type MeetingReadError,
  type PastMeetingsShown,
  type RecordedMeeting,
} from "../meetings/core";
import { heldElsewhereIn, isOnAnotherPhone, type HeldElsewhere } from "../meetings/held-elsewhere";
import type { GetMeetingError } from "../recording/core";
import type { RequestFailure } from "../session/core";
import type { ChipTone } from "../ui/colourRoles";
import { memberColourOf } from "../ui/core";

export type StartMeetingError = MeetingErrors["start"] | RequestFailure;

export type EndMeetingError = MeetingErrors["end"] | RequestFailure;

export type MeetingStartNotice = { readonly kind: "too-many-meetings-today" | "unreachable" | OtherPhoneError };

export type MeetingStartShown =
  | { readonly kind: "needs-consent" | "started"; readonly meetingId: MeetingId; readonly heldOn?: MeetingHeldOn | undefined }
  | { readonly kind: "over"; readonly meetingId: MeetingId }
  | MeetingStartNotice;

const meetingShown = (meeting: MeetingView): MeetingStartShown => {
  if (meeting.status !== "in-progress") return { kind: "over", meetingId: meeting.id };
  return { kind: meeting.consent ? "started" : "needs-consent", meetingId: meeting.id, heldOn: meeting.heldOn };
};

type HomeMeetings = {
  readonly agendaMeeting: AgendaMeeting | undefined;
  readonly start: MeetingStartShown | undefined;
  readonly keptRecordingOf?: MeetingId | undefined;
};

type MeetingUnderWay = {
  readonly meetingId: MeetingId;
  readonly consented: boolean;
  readonly heldOn?: MeetingHeldOn | undefined;
};

type InProgressMeeting = Extract<AgendaMeeting, { readonly kind: "in-progress" }>;

type StartUnderWay = Extract<MeetingStartShown, { readonly kind: "needs-consent" | "started" }>;

const inProgressIn = (agendaMeeting: AgendaMeeting | undefined): InProgressMeeting | undefined =>
  agendaMeeting?.kind === "in-progress" ? agendaMeeting : undefined;

const isUnderWay = (start: MeetingStartShown | undefined): start is StartUnderWay =>
  start?.kind === "needs-consent" || start?.kind === "started";

const consentedInAgenda = (inAgenda: InProgressMeeting | undefined, meetingId: MeetingId) =>
  inAgenda?.meetingId === meetingId && inAgenda.consented;

const underWayFrom = (start: StartUnderWay, inAgenda: InProgressMeeting | undefined): MeetingUnderWay => ({
  meetingId: start.meetingId,
  consented: start.kind === "started" || consentedInAgenda(inAgenda, start.meetingId),
  heldOn: start.heldOn,
});

const overSinceAgendaLoaded = (start: MeetingStartShown | undefined, inAgenda: InProgressMeeting | undefined) =>
  start?.kind === "over" && start.meetingId === inAgenda?.meetingId;

const meetingUnderWay = ({ agendaMeeting, start }: HomeMeetings): MeetingUnderWay | undefined => {
  const inAgenda = inProgressIn(agendaMeeting);
  if (isUnderWay(start)) return underWayFrom(start, inAgenda);
  return inAgenda && !overSinceAgendaLoaded(start, inAgenda) ? inAgenda : undefined;
};

const noticeAfterStart = (start: MeetingStartShown | undefined): MeetingStartNotice | undefined =>
  !start || isUnderWay(start) || start.kind === "over" ? undefined : start;

export const startOnReturn = (start: MeetingStartShown | undefined): MeetingStartShown | undefined =>
  isOnAnotherPhone(start?.kind) ? undefined : start;

type ScheduledMeeting = Extract<AgendaMeeting, { readonly kind: "scheduled" }>;

const daysUntil = ({ startsAt, timeZone }: ScheduledMeeting, now: Date) =>
  daysBetween(localDateOf(now, timeZone), localDateOf(new Date(startsAt), timeZone));

const isDueTodayOrLastNight = (meeting: ScheduledMeeting, now: Date) => daysUntil(meeting, now) <= 0;

const isOver = (meeting: AgendaMeeting, thrownAway: readonly MeetingId[], now: Date) => {
  switch (meeting.kind) {
    case "scheduled":
      return !endsAfter(new Date(meeting.startsAt), now);
    case "in-progress":
      return thrownAway.includes(meeting.meetingId);
    case "unscheduled":
      return false;
  }
};

export const agendaUntilMeetingIsOver = (
  agenda: AgendaView | undefined,
  thrownAway: readonly MeetingId[],
  now: Date,
): AgendaView | undefined => (agenda && isOver(agenda.meeting, thrownAway, now) ? undefined : agenda);

export const startUntilThrownAway = (
  start: MeetingStartShown | undefined,
  thrownAway: readonly MeetingId[],
): MeetingStartShown | undefined =>
  isUnderWay(start) && thrownAway.includes(start.meetingId) ? { kind: "over", meetingId: start.meetingId } : start;

type LeadsWithNoneUnderWay = "pick-when-to-meet" | "start-meeting" | "add-topic" | "not-known-yet";

export type LeadingAction =
  | { readonly kind: LeadsWithNoneUnderWay; readonly notice?: MeetingStartNotice | undefined }
  | { readonly kind: "agree-to-recording"; readonly meetingId: MeetingId; readonly heldOn?: MeetingHeldOn | undefined }
  | { readonly kind: "record"; readonly meetingId: MeetingId; readonly heldOn?: MeetingHeldOn | undefined }
  | { readonly kind: "held-elsewhere"; readonly meetingId: MeetingId; readonly held: HeldElsewhere; readonly keptRecordingOf?: MeetingId | undefined }
  | { readonly kind: "recording-kept"; readonly keptRecordingOf: MeetingId; readonly underWay?: Pick<MeetingUnderWay, "meetingId" | "heldOn"> };

const leadsWithNoneUnderWay = (nextMeeting: AgendaMeeting | undefined, now: Date): LeadsWithNoneUnderWay => {
  switch (nextMeeting?.kind) {
    case "unscheduled":
      return "pick-when-to-meet";
    case "scheduled":
      return isDueTodayOrLastNight(nextMeeting, now) ? "start-meeting" : "add-topic";
    case "in-progress":
      return "add-topic";
    case undefined:
      return "not-known-yet";
  }
};

export const leadingAction = (home: HomeMeetings, now: Date): LeadingAction => {
  const underWay = meetingUnderWay(home);
  const { keptRecordingOf } = home;
  if (!underWay && keptRecordingOf) return { kind: "recording-kept", keptRecordingOf };
  if (!underWay) return { kind: leadsWithNoneUnderWay(home.agendaMeeting, now), notice: noticeAfterStart(home.start) };
  const { meetingId, consented, heldOn } = underWay;
  const held = heldElsewhereIn(underWay);
  if (held) return { kind: "held-elsewhere", meetingId, held, keptRecordingOf };
  if (keptRecordingOf) return { kind: "recording-kept", keptRecordingOf, underWay: { meetingId, heldOn } };
  return { kind: consented ? "record" : "agree-to-recording", meetingId, heldOn };
};

export const addTopicLeads = (action: LeadingAction): boolean =>
  action.kind === "add-topic" || (action.kind === "held-elsewhere" && !action.keptRecordingOf);

export const meetingToFollow = (home: HomeMeetings): MeetingId | undefined => meetingUnderWay(home)?.meetingId;

export const afterMeetingLoaded = (result: Result<MeetingView, GetMeetingError>): MeetingStartShown | undefined =>
  result.ok ? meetingShown(result.value) : undefined;

export const afterMeetingStarted = (
  result: Result<MeetingView, StartMeetingError>,
): MeetingStartShown | undefined => {
  if (result.ok) return meetingShown(result.value);
  switch (result.error) {
    case "unreachable":
    case "too-many-meetings-today":
    case "on-partners-phone":
    case "on-your-other-phone":
      return { kind: result.error };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};

export type EndMeetingQuestion = {
  readonly key: `home.endMeetingQuestion${"" | "ThisPhone" | "OtherPhone" | "RecordingKept"}`;
  readonly values?: { readonly partner: string };
  readonly more?: "home.keptRecordingStays";
};

export type MeetingToEnd = {
  readonly meetingId: MeetingId;
  readonly heldOn: MeetingHeldOn | undefined;
  readonly keptRecordingOf?: MeetingId | undefined;
};

const questionWithNoneKept = (heldOn: MeetingHeldOn | undefined, partnerName: string): EndMeetingQuestion => {
  switch (heldOn?.kind) {
    case "this-phone":
      return { key: "home.endMeetingQuestionThisPhone" };
    case "your-other-phone":
      return { key: "home.endMeetingQuestionOtherPhone" };
    case "partners-phone":
    case undefined:
      return { key: "home.endMeetingQuestion", values: { partner: partnerName } };
  }
};

export const endMeetingQuestion = (meeting: MeetingToEnd, partnerName: string): EndMeetingQuestion => {
  const { heldOn, keptRecordingOf } = meeting;
  if (!keptRecordingOf) return questionWithNoneKept(heldOn, partnerName);
  if (heldOn?.kind === "this-phone") return { key: "home.endMeetingQuestionRecordingKept" };
  return { ...questionWithNoneKept(heldOn, partnerName), more: "home.keptRecordingStays" };
};

export type EndMeetingProblem = "home.recordingUnderWay" | "home.keptRecordingAwaited" | "common.unreachable";

export type AfterEndAsked =
  | { readonly kind: "over"; readonly meetingId: MeetingId }
  | { readonly kind: "not-ended"; readonly problem: EndMeetingProblem };

export const mayBeAnUnusedSlot = (result: Result<MeetingView, EndMeetingError>): boolean =>
  !result.ok && result.error === "recording-under-way";

const awaitsTheKeptRecording = ({ meetingId, heldOn, keptRecordingOf }: MeetingToEnd): boolean =>
  meetingId === keptRecordingOf && !heldElsewhereIn({ heldOn });

export const afterEndAsked = (
  result: Result<MeetingView, EndMeetingError>,
  meeting: MeetingToEnd,
): AfterEndAsked | undefined => {
  const { meetingId } = meeting;
  if (result.ok) return { kind: "over", meetingId };
  switch (result.error) {
    case "meeting-not-in-progress":
    case "meeting-not-found":
      return { kind: "over", meetingId };
    case "recording-under-way":
      return { kind: "not-ended", problem: awaitsTheKeptRecording(meeting) ? "home.keptRecordingAwaited" : "home.recordingUnderWay" };
    case "unreachable":
      return { kind: "not-ended", problem: "common.unreachable" };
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

const whenOf = (meeting: AgendaMeeting, now: Date): NextMeetingWhen => {
  switch (meeting.kind) {
    case "in-progress":
      return { key: "home.meetingUnderWay" };
    case "unscheduled":
      return { key: "home.noMeetingScheduled" };
    case "scheduled": {
      if (isDueTodayOrLastNight(meeting, now)) return { key: "home.nextMeetingToday" };
      const days = daysUntil(meeting, now);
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
  const topicCounts = household.members.map((member): MemberTopicCount => ({
    memberId: member.id,
    name: member.name,
    tone: memberColourOf(household, member.id) ?? "neutral",
    count: topics.filter(({ author }) => author === member.id).length,
  }));
  const [soonest] = [...importantDatesComingUp(agenda)].sort((first, second) => first.on.localeCompare(second.on));
  return {
    when: whenOf(agenda.meeting, now),
    startsAt: startsAtOf(agenda.meeting, household.language),
    topicCounts:
      agenda.meeting.kind === "unscheduled" ? topicCounts.filter(({ count }) => count > 0) : topicCounts,
    importantDateSoon: soonest?.importantDate.kind,
  };
};

export const homeAgendaAfterLoading = (result: Result<AgendaView, LoadAgendaError>): AgendaView | undefined => {
  const screen = screenAfterLoading(result);
  return screen?.kind === "loaded" ? screen.agenda : undefined;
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
        openCount: openCountOf(listed),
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
