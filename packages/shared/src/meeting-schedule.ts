import { z } from "zod";

// The days of the week, in JavaScript's order (Sunday is 0).
export const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;
export const Weekday = z.enum(WEEKDAYS);
export type Weekday = z.infer<typeof Weekday>;

// A day on the Household's calendar, with no time zone: YYYY-MM-DD.
export const LocalDate = z.iso.date();
export type LocalDate = z.infer<typeof LocalDate>;

// A time of day on the Household's clock, 24-hour: HH:MM.
export const LocalTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM, 24-hour");
export type LocalTime = z.infer<typeof LocalTime>;

const isTimeZone = (name: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
};

// An IANA time zone, such as America/New_York.
export const TimeZone = z.string().min(1).max(64).refine(isTimeZone, "an IANA time zone");
export type TimeZone = z.infer<typeof TimeZone>;

export const MAX_WEEKS_BETWEEN_MEETINGS = 4;

// Which week of the month a monthly Meeting falls in. There's no fifth: not
// every month has one.
export const WeekOfMonth = z.enum(["first", "second", "third", "fourth", "last"]);
export type WeekOfMonth = z.infer<typeof WeekOfMonth>;

// How a Meeting Schedule repeats: every N weeks on a weekday, or monthly on
// the Nth (or last) weekday. Both map onto an iCalendar repeat rule.
export const MeetingCadence = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("every-n-weeks"),
    interval: z.number().int().min(1).max(MAX_WEEKS_BETWEEN_MEETINGS),
    weekday: Weekday,
  }),
  z.object({
    kind: z.literal("monthly"),
    week: WeekOfMonth,
    weekday: Weekday,
  }),
]);
export type MeetingCadence = z.infer<typeof MeetingCadence>;

// What the Household asks for when it sets or changes its Meeting Schedule.
// Meetings start at `time` on the Household's clock in `timeZone`, so they
// keep their local time across daylight-saving changes. The first Meeting is
// the first matching day on or after `startsOn` (today if left out, or the
// next Meeting of the schedule it replaces) that hasn't started yet.
export const MeetingScheduleSetting = z.object({
  cadence: MeetingCadence,
  time: LocalTime,
  timeZone: TimeZone,
  startsOn: LocalDate.optional(),
});
export type MeetingScheduleSetting = z.infer<typeof MeetingScheduleSetting>;

// A change to one Meeting of the schedule, named by its occurrence (the date
// the recurrence puts it on). The recurrence itself stays as it is.
export const OccurrenceChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("skip") }),
  z.object({ kind: z.literal("move"), date: LocalDate, time: LocalTime }),
  // Undoes a skip or a move.
  z.object({ kind: z.literal("as-scheduled") }),
]);
export type OccurrenceChange = z.infer<typeof OccurrenceChange>;

export const UpcomingMeeting = z.object({
  // The date the recurrence puts it on, which names it for a change.
  occurrence: LocalDate,
  // When it is, on the Household's clock, after any move.
  date: LocalDate,
  time: LocalTime,
  startsAt: z.iso.datetime(),
  status: z.enum(["scheduled", "moved", "skipped"]),
});
export type UpcomingMeeting = z.infer<typeof UpcomingMeeting>;

export const MeetingScheduleView = z.object({
  cadence: MeetingCadence,
  time: LocalTime,
  timeZone: TimeZone,
  // The first Meeting of this recurrence.
  firstOn: LocalDate,
  // The next Meetings, in order, skipped ones included so they can be undone.
  upcoming: z.array(UpcomingMeeting).readonly(),
});
export type MeetingScheduleView = z.infer<typeof MeetingScheduleView>;

// After a change, whether the calendar invite went out: "no-recipients" when
// no Member has an email.
export const InviteDelivery = z.enum(["sent", "not-sent", "no-recipients"]);
export type InviteDelivery = z.infer<typeof InviteDelivery>;

export const MeetingScheduleSaved = z.object({
  schedule: MeetingScheduleView,
  invites: InviteDelivery,
});
export type MeetingScheduleSaved = z.infer<typeof MeetingScheduleSaved>;

// Why the API refuses a change to one Meeting.
export type OccurrenceChangeError =
  | "not-an-occurrence"
  | "occurrence-over"
  | "move-to-past"
  | "too-many-changes";

export type MeetingScheduleErrors = {
  readonly get: "household-not-set-up" | "no-meeting-schedule";
  readonly set: "household-not-set-up";
  readonly changeOccurrence: "household-not-set-up" | "no-meeting-schedule" | OccurrenceChangeError;
};

export const MeetingId = z.uuid().brand<"MeetingId">();
export type MeetingId = z.infer<typeof MeetingId>;

export const MeetingView = z.object({
  id: MeetingId,
  status: z.enum(["in-progress"]),
  startedAt: z.iso.datetime(),
});
export type MeetingView = z.infer<typeof MeetingView>;

export type MeetingErrors = {
  readonly start: "household-not-set-up";
};
