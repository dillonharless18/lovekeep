import {
  formatLocalTime,
  formatWeekday,
  type InviteDelivery,
  type Language,
  type LocalTime,
  type MeetingScheduleErrors,
  type MeetingScheduleSaved,
  type MeetingScheduleSetting,
  type MeetingScheduleView,
  type MemberView,
  type Result,
  type UpcomingMeeting,
  type Weekday,
  type WeekOfMonth,
} from "@lovekeep/shared";
import type { YouAndPartner } from "../household/core";
import type { Translate } from "../i18n";
import type { RequestFailure } from "../session/core";

export type LoadMeetingScheduleError = MeetingScheduleErrors["get"] | RequestFailure;
export type SetMeetingScheduleError = MeetingScheduleErrors["set"] | RequestFailure;
export type ChangeOccurrenceError = MeetingScheduleErrors["changeOccurrence"] | RequestFailure;

export const CADENCE_CHOICES = ["weekly", "every-2-weeks", "every-3-weeks", "every-4-weeks", "monthly"] as const;
export type CadenceChoice = (typeof CADENCE_CHOICES)[number];

const WEEKS_BETWEEN: Readonly<Record<Exclude<CadenceChoice, "monthly">, number>> = {
  weekly: 1,
  "every-2-weeks": 2,
  "every-3-weeks": 3,
  "every-4-weeks": 4,
};

const choiceForWeeks = (interval: number): CadenceChoice =>
  CADENCE_CHOICES.find((choice) => choice !== "monthly" && WEEKS_BETWEEN[choice] === interval) ?? "weekly";

export type ScheduleFormValues = {
  readonly cadence: CadenceChoice;
  readonly week: WeekOfMonth;
  readonly weekday: Weekday;
  readonly time: LocalTime;
};

export const formValuesFor = (schedule: MeetingScheduleView | undefined): ScheduleFormValues => {
  if (!schedule) return { cadence: "weekly", week: "first", weekday: "sunday", time: "19:00" };
  const { cadence, time } = schedule;
  return cadence.kind === "monthly"
    ? { cadence: "monthly", week: cadence.week, weekday: cadence.weekday, time }
    : { cadence: choiceForWeeks(cadence.interval), week: "first", weekday: cadence.weekday, time };
};

export const settingFrom = ({ cadence, week, weekday, time }: ScheduleFormValues): MeetingScheduleSetting => ({
  cadence:
    cadence === "monthly"
      ? { kind: "monthly", week, weekday }
      : { kind: "every-n-weeks", interval: WEEKS_BETWEEN[cadence], weekday },
  time,
});

export const cadenceDescription = (schedule: MeetingScheduleView, language: Language, t: Translate): string => {
  const { cadence } = schedule;
  const weekday = formatWeekday(cadence.weekday, language);
  const time = formatLocalTime(schedule.time, language);
  if (cadence.kind === "monthly") {
    return t("schedule.monthly", { week: t(`schedule.ordinals.${cadence.week}`), weekday, time });
  }
  return cadence.interval === 1
    ? t("schedule.everyWeek", { weekday, time })
    : t("schedule.everyNWeeks", { count: cadence.interval, weekday, time });
};

export type ScheduleScreen =
  | { readonly kind: "unreachable" }
  | { readonly kind: "loaded"; readonly schedule: MeetingScheduleView | undefined };

export type ScheduleLoadResult = Result<MeetingScheduleView, LoadMeetingScheduleError>;

export const screenAfterLoading = (result: ScheduleLoadResult): ScheduleScreen | undefined => {
  if (result.ok) return { kind: "loaded", schedule: result.value };
  switch (result.error) {
    case "no-meeting-schedule":
      return { kind: "loaded", schedule: undefined };
    case "unreachable":
      return { kind: "unreachable" };
    case "signed-out":
    case "household-not-set-up":
      return undefined;
  }
};

export type InviteRecipients = "both" | "you" | "partner" | "none";

const recipientsAmong = (
  { you, partner }: YouAndPartner,
  isRecipient: (member: MemberView) => boolean,
): InviteRecipients => {
  if (isRecipient(you)) return isRecipient(partner) ? "both" : "you";
  return isRecipient(partner) ? "partner" : "none";
};

export const inviteRecipientsOf = (couple: YouAndPartner): InviteRecipients =>
  recipientsAmong(couple, ({ email }) => email !== undefined);

const inviteNotices = {
  "not-sent": { key: "schedule.invitesNotSent", problem: true },
  "no-recipients": { key: "schedule.noRecipients", problem: false },
  "over-budget": { key: "schedule.invitesOverBudget", problem: true },
  unchanged: { key: "schedule.invitesUnchanged", problem: false },
} as const satisfies Readonly<Record<Exclude<InviteDelivery, "sent">, { key: string; problem: boolean }>>;

type ChangeError = SetMeetingScheduleError | ChangeOccurrenceError;

const LEFT_TO_THE_SESSION = undefined;

const changeProblems = {
  "no-meeting-schedule": "schedule.scheduleGone",
  "not-an-occurrence": "schedule.notAnOccurrence",
  "occurrence-over": "schedule.occurrenceOver",
  "move-to-past": "schedule.moveToPast",
  "too-far-ahead": "schedule.tooFarAhead",
  "too-many-changes": "schedule.tooManyChanges",
  unreachable: "common.unreachable",
  "signed-out": LEFT_TO_THE_SESSION,
  "household-not-set-up": LEFT_TO_THE_SESSION,
} as const satisfies Readonly<Record<ChangeError, string | undefined>>;

export type ScheduleMessage = {
  readonly key:
    | `schedule.invitesSent.${InviteRecipients}`
    | (typeof inviteNotices)[keyof typeof inviteNotices]["key"]
    | NonNullable<(typeof changeProblems)[ChangeError]>;
  readonly problem: boolean;
};

export type AfterScheduleChange = {
  readonly schedule?: MeetingScheduleView;
  readonly message?: ScheduleMessage;
};

const inviteMessage = ({ invites, sentTo }: MeetingScheduleSaved, couple: YouAndPartner): ScheduleMessage =>
  invites === "sent"
    ? { key: `schedule.invitesSent.${recipientsAmong(couple, ({ id }) => sentTo.includes(id))}`, problem: false }
    : inviteNotices[invites];

export const afterScheduleChanged = (
  result: Result<MeetingScheduleSaved, ChangeError>,
  couple: YouAndPartner,
): AfterScheduleChange => {
  if (result.ok) return { schedule: result.value.schedule, message: inviteMessage(result.value, couple) };
  const key = changeProblems[result.error];
  return key ? { message: { key, problem: true } } : {};
};

export type ShownScheduleMessage = {
  readonly key: ScheduleMessage["key"] | "schedule.invitesWaiting";
  readonly problem: boolean;
  readonly offersEmails: boolean;
};

export const messageNow = (message: ScheduleMessage, recipients: InviteRecipients): ShownScheduleMessage => {
  if (message.key !== "schedule.noRecipients") return { ...message, offersEmails: false };
  return recipients === "none"
    ? { ...message, offersEmails: true }
    : { key: "schedule.invitesWaiting", problem: false, offersEmails: false };
};

type Occurrence = UpcomingMeeting["occurrence"];

export const meetingShowingMessage = (
  changed: Occurrence | undefined,
  upcoming: readonly Pick<UpcomingMeeting, "occurrence">[],
): Occurrence | undefined => upcoming.find(({ occurrence }) => occurrence === changed)?.occurrence;
