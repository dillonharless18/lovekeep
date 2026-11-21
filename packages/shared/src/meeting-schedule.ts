import { z } from "zod";
import { MemberId } from "./households";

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

export const LocalDate = z.iso.date();
export type LocalDate = z.infer<typeof LocalDate>;

export const LocalTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM, 24-hour");
export type LocalTime = z.infer<typeof LocalTime>;

const canonicalTimeZone = (name: string): string | undefined => {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};

// Intl accepts offsets such as "+05:30", which aren't zones: an iCalendar
// TZID must name one. Intl.supportedValuesOf lists only region zones, and
// leaves out UTC. An engine without it only ever parses zones the API has
// already checked.
const supportedTimeZones =
  typeof Intl.supportedValuesOf === "function"
    ? new Set([...Intl.supportedValuesOf("timeZone"), "UTC"])
    : undefined;

export const TimeZone = z
  .string()
  .min(1)
  .max(64)
  .transform((name, context) => {
    const canonical = canonicalTimeZone(name);
    if (canonical === undefined || (supportedTimeZones && !supportedTimeZones.has(canonical))) {
      context.addIssue({ code: "custom", message: "an IANA time zone" });
      return z.NEVER;
    }
    return canonical;
  });
export type TimeZone = z.infer<typeof TimeZone>;

export const MAX_WEEKS_BETWEEN_MEETINGS = 4;

export const WeekOfMonth = z.enum(["first", "second", "third", "fourth", "last"]);
export type WeekOfMonth = z.infer<typeof WeekOfMonth>;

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

export const MeetingScheduleSetting = z.object({
  cadence: MeetingCadence,
  time: LocalTime,
  timeZone: TimeZone,
  startsOn: LocalDate.optional(),
});
export type MeetingScheduleSetting = z.infer<typeof MeetingScheduleSetting>;

export const MeetingRule = z.object({
  cadence: MeetingCadence,
  time: LocalTime,
  timeZone: TimeZone,
  firstOn: LocalDate,
  lastStartedOn: LocalDate.optional(),
});
export type MeetingRule = z.infer<typeof MeetingRule>;

export const ChangedOccurrence = z.discriminatedUnion("kind", [
  z.object({ occurrence: LocalDate, kind: z.literal("skipped") }),
  z.object({ occurrence: LocalDate, kind: z.literal("moved"), date: LocalDate, time: LocalTime }),
]);
export type ChangedOccurrence = z.infer<typeof ChangedOccurrence>;

export const OccurrenceChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("skip") }),
  z.object({ kind: z.literal("move"), date: LocalDate, time: LocalTime }),
  z.object({ kind: z.literal("as-scheduled") }),
]);
export type OccurrenceChange = z.infer<typeof OccurrenceChange>;

export const UpcomingMeeting = z.object({
  occurrence: LocalDate,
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
  firstOn: LocalDate,
  upcoming: z.array(UpcomingMeeting).readonly(),
});
export type MeetingScheduleView = z.infer<typeof MeetingScheduleView>;

export const InviteDelivery = z.enum(["sent", "not-sent", "no-recipients", "over-budget", "unchanged"]);
export type InviteDelivery = z.infer<typeof InviteDelivery>;

export const MeetingScheduleSaved = z.object({
  schedule: MeetingScheduleView,
  invites: InviteDelivery,
});
export type MeetingScheduleSaved = z.infer<typeof MeetingScheduleSaved>;

export type OccurrenceChangeError =
  | "not-an-occurrence"
  | "occurrence-over"
  | "move-to-past"
  | "too-far-ahead"
  | "too-many-changes";

export type MeetingScheduleErrors = {
  readonly get: "household-not-set-up" | "no-meeting-schedule";
  readonly set: "household-not-set-up" | "too-far-ahead";
  readonly changeOccurrence: "household-not-set-up" | "no-meeting-schedule" | OccurrenceChangeError;
};

export const MeetingId = z.uuid().brand<"MeetingId">();
export type MeetingId = z.infer<typeof MeetingId>;

export const ConsentView = z.object({
  givenAt: z.iso.datetime(),
  recordingMemberId: MemberId,
  members: z.array(z.object({ id: MemberId, name: z.string() })),
});
export type ConsentView = z.infer<typeof ConsentView>;

export const MeetingView = z.object({
  id: MeetingId,
  status: z.enum(["in-progress"]),
  startedAt: z.iso.datetime(),
  consent: ConsentView.nullable(),
});
export type MeetingView = z.infer<typeof MeetingView>;

export type MeetingErrors = {
  readonly start: "household-not-set-up";
  readonly recordConsent: "household-not-set-up" | "meeting-not-found";
};
