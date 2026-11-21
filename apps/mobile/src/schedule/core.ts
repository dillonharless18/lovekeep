import {
  err,
  formatLocalTime,
  formatWeekday,
  LocalTime,
  MeetingScheduleSetting,
  OccurrenceChange,
  ok,
  TimeZone,
  type InviteDelivery,
  type Language,
  type MeetingScheduleErrors,
  type MeetingScheduleSaved,
  type MeetingScheduleView,
  type Result,
  type Weekday,
  type WeekOfMonth,
} from "@kin/shared";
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
  readonly time: string;
};

export const formValuesFor = (schedule: MeetingScheduleView | undefined): ScheduleFormValues => {
  if (!schedule) return { cadence: "weekly", week: "first", weekday: "sunday", time: "19:00" };
  const { cadence, time } = schedule;
  return cadence.kind === "monthly"
    ? { cadence: "monthly", week: cadence.week, weekday: cadence.weekday, time }
    : { cadence: choiceForWeeks(cadence.interval), week: "first", weekday: cadence.weekday, time };
};

const typedTime = (text: string): LocalTime | undefined => {
  const trimmed = text.trim();
  const parsed = LocalTime.safeParse(/^\d:\d{2}$/.test(trimmed) ? `0${trimmed}` : trimmed);
  return parsed.success ? parsed.data : undefined;
};

export const settingFrom = (values: ScheduleFormValues): Result<MeetingScheduleSetting, "schedule.timeInvalid"> => {
  const time = typedTime(values.time);
  if (!time) return err("schedule.timeInvalid");
  const setting = MeetingScheduleSetting.safeParse({
    cadence:
      values.cadence === "monthly"
        ? { kind: "monthly", week: values.week, weekday: values.weekday }
        : { kind: "every-n-weeks", interval: WEEKS_BETWEEN[values.cadence], weekday: values.weekday },
    time,
  });
  if (!setting.success) throw new Error(`The schedule form built an invalid setting: ${setting.error.message}`);
  return ok(setting.data);
};

export const moveFrom = (date: string, time: string): Result<OccurrenceChange, "schedule.moveInvalid"> => {
  const move = OccurrenceChange.safeParse({ kind: "move", date: date.trim(), time: typedTime(time) });
  return move.success ? ok(move.data) : err("schedule.moveInvalid");
};

type Translate = (key: string, params?: Record<string, string | number>) => string;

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

export const screenAfterLoading = (
  result: Result<MeetingScheduleView, LoadMeetingScheduleError>,
): ScheduleScreen | undefined => {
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

const inviteNotices = {
  sent: { key: "schedule.invitesSent", problem: false },
  "not-sent": { key: "schedule.invitesNotSent", problem: true },
  "no-recipients": { key: "schedule.noRecipients", problem: false },
  "over-budget": { key: "schedule.invitesOverBudget", problem: true },
  unchanged: { key: "schedule.invitesUnchanged", problem: false },
} as const satisfies Readonly<Record<InviteDelivery, { key: string; problem: boolean }>>;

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
    | (typeof inviteNotices)[InviteDelivery]["key"]
    | NonNullable<(typeof changeProblems)[ChangeError]>
    | "schedule.timeInvalid"
    | "schedule.moveInvalid";
  readonly problem: boolean;
};

export type AfterScheduleChange = {
  readonly schedule?: MeetingScheduleView;
  readonly message?: ScheduleMessage;
};

export const afterScheduleChanged = (result: Result<MeetingScheduleSaved, ChangeError>): AfterScheduleChange => {
  if (result.ok) return { schedule: result.value.schedule, message: inviteNotices[result.value.invites] };
  const key = changeProblems[result.error];
  return key ? { message: { key, problem: true } } : {};
};

export const phoneTimeZoneOffer = (householdTimeZone: TimeZone, deviceTimeZone: string): TimeZone | undefined => {
  const phone = TimeZone.safeParse(deviceTimeZone);
  return phone.success && phone.data !== householdTimeZone ? phone.data : undefined;
};

export const afterTimeZoneChanged = (result: Result<void, "unreachable">): ScheduleMessage | undefined =>
  result.ok ? undefined : { key: "common.unreachable", problem: true };

export const formProblem = (key: "schedule.timeInvalid" | "schedule.moveInvalid"): ScheduleMessage => ({
  key,
  problem: true,
});
