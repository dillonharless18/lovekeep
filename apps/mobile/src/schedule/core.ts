import {
  err,
  formatLocalTime,
  formatWeekday,
  LocalTime,
  MeetingScheduleSetting,
  OccurrenceChange,
  ok,
  type InviteDelivery,
  type Language,
  type MeetingErrors,
  type MeetingScheduleErrors,
  type MeetingScheduleView,
  type Result,
  type TimeZone,
  type Weekday,
  type WeekOfMonth,
} from "@kin/shared";
import type { RequestFailure } from "../session/core";

// Why each Meeting Schedule call to the Kin API failed.
export type LoadMeetingScheduleError = MeetingScheduleErrors["get"] | RequestFailure;
export type SetMeetingScheduleError = MeetingScheduleErrors["set"] | RequestFailure;
export type ChangeOccurrenceError = MeetingScheduleErrors["changeOccurrence"] | RequestFailure;
export type StartMeetingError = MeetingErrors["start"] | RequestFailure;

// The schedule form: how often (every 1–4 weeks, or monthly), the week of the
// month for monthly, the weekday and the time as typed.
export type Repeat = "1" | "2" | "3" | "4" | "monthly";
export const REPEATS: readonly Repeat[] = ["1", "2", "3", "4", "monthly"];

export type ScheduleFormValues = {
  readonly repeat: Repeat;
  readonly week: WeekOfMonth;
  readonly weekday: Weekday;
  readonly time: string;
};

// The form as it opens: the schedule being changed, or a weekly evening.
export const formValuesFor = (schedule: MeetingScheduleView | undefined): ScheduleFormValues => {
  if (!schedule) return { repeat: "1", week: "first", weekday: "sunday", time: "19:00" };
  const { cadence, time } = schedule;
  return cadence.kind === "monthly"
    ? { repeat: "monthly", week: cadence.week, weekday: cadence.weekday, time }
    : { repeat: String(cadence.interval) as Repeat, week: "first", weekday: cadence.weekday, time };
};

// "7:05" and "07:05" both mean 07:05.
const typedTime = (text: string): LocalTime | undefined => {
  const trimmed = text.trim();
  const parsed = LocalTime.safeParse(/^\d:\d{2}$/.test(trimmed) ? `0${trimmed}` : trimmed);
  return parsed.success ? parsed.data : undefined;
};

export const settingFrom = (
  values: ScheduleFormValues,
  timeZone: TimeZone,
): Result<MeetingScheduleSetting, "schedule.timeInvalid"> => {
  const time = typedTime(values.time);
  if (!time) return err("schedule.timeInvalid");
  const setting = MeetingScheduleSetting.safeParse({
    cadence:
      values.repeat === "monthly"
        ? { kind: "monthly", week: values.week, weekday: values.weekday }
        : { kind: "every-n-weeks", interval: Number(values.repeat), weekday: values.weekday },
    time,
    timeZone,
  });
  // The form offers only valid choices, so anything else is a bug.
  if (!setting.success) throw new Error(`The schedule form built an invalid setting: ${setting.error.message}`);
  return ok(setting.data);
};

export const moveFrom = (date: string, time: string): Result<OccurrenceChange, "schedule.moveInvalid"> => {
  const move = OccurrenceChange.safeParse({ kind: "move", date: date.trim(), time: typedTime(time) });
  return move.success ? ok(move.data) : err("schedule.moveInvalid");
};

type Translate = (key: string, params?: Record<string, string | number>) => string;

// The recurrence in words, such as "Every 2 weeks on Tuesday at 7:00 PM".
// Weekday and time come from Intl, in the reader's language.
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

export const inviteNotice = (delivery: InviteDelivery) =>
  (
    {
      sent: "schedule.invitesSent",
      "not-sent": "schedule.invitesNotSent",
      "no-recipients": "schedule.noRecipients",
    } as const
  )[delivery];

// What to tell someone whose change to one Meeting didn't go through. Losing
// the session or the Household is the session's to handle.
export const occurrenceProblem = (
  error: Exclude<ChangeOccurrenceError, "signed-out" | "household-not-set-up">,
) =>
  (
    {
      "no-meeting-schedule": "schedule.notAnOccurrence",
      "not-an-occurrence": "schedule.notAnOccurrence",
      "occurrence-over": "schedule.occurrenceOver",
      "move-to-past": "schedule.moveToPast",
      "too-many-changes": "schedule.tooManyChanges",
      unreachable: "common.unreachable",
    } as const
  )[error];
