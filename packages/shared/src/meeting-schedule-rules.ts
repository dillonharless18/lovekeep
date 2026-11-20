import {
  WEEKDAYS,
  type LocalDate,
  type LocalTime,
  type MeetingCadence,
  type MeetingScheduleSetting,
  type MeetingScheduleView,
  type OccurrenceChange,
  type OccurrenceChangeError,
  type TimeZone,
  type UpcomingMeeting,
  type Weekday,
} from "./meeting-schedule";
import { err, ok, type Result } from "./result";

// The rules of a Meeting Schedule, as pure functions of the schedule and the
// time. Shared, so the API and the app's stand-in for it follow one set.

// How long a Meeting is held for, in calendars and in deciding when one is
// over.
export const MEETING_LENGTH_MINUTES = 60;
// How many upcoming Meetings a schedule lists.
export const UPCOMING_MEETINGS = 8;
// How many single Meetings may be skipped or moved at once.
export const MAX_OCCURRENCE_CHANGES = 50;

// The repeat rule. `firstOn` is its first Meeting, which also sets the rhythm
// of every-N-weeks Meetings.
export type MeetingRule = {
  readonly cadence: MeetingCadence;
  readonly time: LocalTime;
  readonly timeZone: TimeZone;
  readonly firstOn: LocalDate;
};

// One Meeting skipped or moved, named by the date the rule puts it on.
export type ChangedOccurrence =
  | { readonly occurrence: LocalDate; readonly kind: "skipped" }
  | {
      readonly occurrence: LocalDate;
      readonly kind: "moved";
      readonly date: LocalDate;
      readonly time: LocalTime;
    };

// The rule plus its changes to single Meetings, in date order.
export type MeetingRecurrence = {
  readonly rule: MeetingRule;
  readonly changes: readonly ChangedOccurrence[];
};

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const MEETING_LENGTH_MS = MEETING_LENGTH_MINUTES * MINUTE_MS;

// --- Local dates, as whole days since 1970-01-01 ---

const daysOf = (date: LocalDate): number => {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
};

const dateOf = (days: number): LocalDate => new Date(days * DAY_MS).toISOString().slice(0, 10);

export const addDays = (date: LocalDate, days: number): LocalDate => dateOf(daysOf(date) + days);

export const weekdayOf = (date: LocalDate): Weekday => {
  const weekday = WEEKDAYS[new Date(daysOf(date) * DAY_MS).getUTCDay()];
  if (!weekday) throw new Error(`No weekday for ${date}`);
  return weekday;
};

const weekdayIndex = (weekday: Weekday) => WEEKDAYS.indexOf(weekday);

const later = (a: LocalDate, b: LocalDate) => (a > b ? a : b);

// --- Time zones ---

const offsetFormats = new Map<string, Intl.DateTimeFormat>();

// The zone's offset from UTC at an instant, in minutes (New York in winter: -300).
export const offsetMinutesAt = (timeZone: TimeZone, instant: Date): number => {
  let format = offsetFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
    offsetFormats.set(timeZone, format);
  }
  const name = format.formatToParts(instant).find(({ type }) => type === "timeZoneName")?.value;
  const match = name?.match(/^GMT([+-])(\d{2}):(\d{2})$/);
  if (!match) return 0; // "GMT" itself
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === "-" ? -minutes : minutes;
};

// The day on the zone's calendar at an instant.
export const localDateOf = (instant: Date, timeZone: TimeZone): LocalDate =>
  new Date(instant.getTime() + offsetMinutesAt(timeZone, instant) * MINUTE_MS)
    .toISOString()
    .slice(0, 10);

const minutesOf = (time: LocalTime) => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

// The instant a time on the zone's clock happens. A time skipped when the
// clocks go forward is read with the offset before the change, so it lands
// that much later; a time that happens twice when they go back is the earlier.
export const instantOf = (date: LocalDate, time: LocalTime, timeZone: TimeZone): Date => {
  const asIfUtc = daysOf(date) * DAY_MS + minutesOf(time) * MINUTE_MS;
  const before = offsetMinutesAt(timeZone, new Date(asIfUtc - DAY_MS));
  const after = offsetMinutesAt(timeZone, new Date(asIfUtc + DAY_MS));
  const valid = [before, after]
    .map((offset) => asIfUtc - offset * MINUTE_MS)
    .filter((instant) => offsetMinutesAt(timeZone, new Date(instant)) * MINUTE_MS === asIfUtc - instant)
    .sort((a, b) => a - b);
  return new Date(valid[0] ?? asIfUtc - before * MINUTE_MS);
};

// --- Occurrences ---

const nthWeekday = (cadence: Extract<MeetingCadence, { kind: "monthly" }>, year: number, month: number) => {
  const target = weekdayIndex(cadence.weekday);
  if (cadence.week === "last") {
    const lastDay = Date.UTC(year, month + 1, 0) / DAY_MS;
    const lastWeekday = new Date(lastDay * DAY_MS).getUTCDay();
    return dateOf(lastDay - ((lastWeekday - target + 7) % 7));
  }
  const firstDay = Date.UTC(year, month, 1) / DAY_MS;
  const firstWeekday = new Date(firstDay * DAY_MS).getUTCDay();
  const nth = ["first", "second", "third", "fourth"].indexOf(cadence.week);
  return dateOf(firstDay + ((target - firstWeekday + 7) % 7) + 7 * nth);
};

// Dates matching the cadence's day, from `from` on, ignoring any rhythm of
// every-N-weeks: the candidates for a first Meeting.
function* matchingDays(cadence: MeetingCadence, from: LocalDate): Generator<LocalDate> {
  if (cadence.kind === "every-n-weeks") {
    const ahead = (weekdayIndex(cadence.weekday) - weekdayIndex(weekdayOf(from)) + 7) % 7;
    for (let date = addDays(from, ahead); ; date = addDays(date, 7)) yield date;
  }
  const start = new Date(daysOf(from) * DAY_MS);
  for (let months = 0; ; months++) {
    const date = nthWeekday(cadence, start.getUTCFullYear(), start.getUTCMonth() + months);
    if (date >= from) yield date;
  }
}

// The rule's Meeting dates, from `from` on.
function* occurrencesFrom(rule: MeetingRule, from: LocalDate): Generator<LocalDate> {
  const start = later(from, rule.firstOn);
  if (rule.cadence.kind === "monthly") {
    yield* matchingDays(rule.cadence, start);
    return;
  }
  const step = 7 * rule.cadence.interval;
  const steps = Math.ceil((daysOf(start) - daysOf(rule.firstOn)) / step);
  for (let date = addDays(rule.firstOn, steps * step); ; date = addDays(date, step)) yield date;
}

export const isOccurrence = (rule: MeetingRule, date: LocalDate): boolean => {
  const first = occurrencesFrom(rule, date).next();
  return !first.done && first.value === date;
};

const endsAfter = (start: Date, now: Date) => start.getTime() + MEETING_LENGTH_MS > now.getTime();

// When a Meeting is held, after any move.
const heldAt = (rule: MeetingRule, occurrence: LocalDate, change: ChangedOccurrence | undefined) =>
  change?.kind === "moved"
    ? { date: change.date, time: change.time }
    : { date: occurrence, time: rule.time };

const startOf = (rule: MeetingRule, occurrence: LocalDate, change: ChangedOccurrence | undefined) => {
  const { date, time } = heldAt(rule, occurrence, change);
  return instantOf(date, time, rule.timeZone);
};

// A change still matters while either the Meeting it names or the one it
// moved to isn't over.
const stillMatters = (rule: MeetingRule, now: Date) => (change: ChangedOccurrence) =>
  endsAfter(instantOf(change.occurrence, rule.time, rule.timeZone), now) ||
  endsAfter(startOf(rule, change.occurrence, change), now);

const inOrder = (changes: readonly ChangedOccurrence[]) =>
  [...changes].sort((a, b) => (a.occurrence < b.occurrence ? -1 : 1));

// The next Meetings, skipped ones included, in the order they're held.
export const upcomingMeetings = (
  recurrence: MeetingRecurrence,
  now: Date,
  count: number = UPCOMING_MEETINGS,
): readonly UpcomingMeeting[] => {
  const { rule, changes } = recurrence;
  const changeOn = new Map(changes.map((change) => [change.occurrence, change]));
  // Yesterday on, so a Meeting running past midnight is still found.
  const from = addDays(localDateOf(now, rule.timeZone), -1);

  // Enough of the rule's own dates that `count` of them are unchanged; every
  // changed Meeting is considered as well, wherever it was moved to.
  const candidates = new Set<LocalDate>(changes.map(({ occurrence }) => occurrence));
  let unchanged = 0;
  for (const date of occurrencesFrom(rule, from)) {
    candidates.add(date);
    if (!changeOn.has(date)) unchanged++;
    if (unchanged >= count + 1) break;
  }

  return [...candidates]
    .map((occurrence) => {
      const change = changeOn.get(occurrence);
      const { date, time } = heldAt(rule, occurrence, change);
      const startsAt = instantOf(date, time, rule.timeZone);
      const status = change?.kind === "skipped" ? "skipped" : change ? "moved" : "scheduled";
      return { occurrence, date, time, startsAt, status } as const;
    })
    .filter(({ startsAt }) => endsAfter(startsAt, now))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .slice(0, count)
    .map((meeting) => ({ ...meeting, startsAt: meeting.startsAt.toISOString() }));
};

// The next Meeting that will be held, if any.
export const nextMeeting = (recurrence: MeetingRecurrence, now: Date): UpcomingMeeting | undefined =>
  upcomingMeetings(recurrence, now).find(({ status }) => status !== "skipped");

// The first Meeting of a new rule: the first matching day on or after
// `startsOn` that hasn't started yet. Left out, `startsOn` is the date of the
// replaced schedule's next Meeting, so a change of time or weekday keeps an
// every-other-week rhythm; without one, it's today.
const firstMeetingOf = (input: {
  readonly existing: MeetingRecurrence | undefined;
  readonly setting: MeetingScheduleSetting;
  readonly now: Date;
}): LocalDate => {
  const { existing, setting, now } = input;
  const today = localDateOf(now, setting.timeZone);
  const existingNext = existing && nextOccurrenceOf(existing.rule, now);
  const startsOn = later(setting.startsOn ?? existingNext ?? today, today);
  for (const date of matchingDays(setting.cadence, startsOn)) {
    if (instantOf(date, setting.time, setting.timeZone) > now) return date;
  }
  throw new Error("Unreachable: matching days never end");
};

// The rule's next own date whose Meeting hasn't started, ignoring changes.
const nextOccurrenceOf = (rule: MeetingRule, now: Date): LocalDate | undefined => {
  for (const date of occurrencesFrom(rule, addDays(localDateOf(now, rule.timeZone), -1))) {
    if (instantOf(date, rule.time, rule.timeZone) > now) return date;
  }
  return undefined;
};

// Sets the Household's recurrence, or replaces it. Changes to single Meetings
// that the new rule still holds, and that aren't over, carry over.
export const setRecurrence = (input: {
  readonly existing: MeetingRecurrence | undefined;
  readonly setting: MeetingScheduleSetting;
  readonly now: Date;
}): MeetingRecurrence => {
  const { setting, existing, now } = input;
  const rule: MeetingRule = {
    cadence: setting.cadence,
    time: setting.time,
    timeZone: setting.timeZone,
    firstOn: firstMeetingOf(input),
  };
  const changes = (existing?.changes ?? [])
    .filter(({ occurrence }) => isOccurrence(rule, occurrence))
    .filter(stillMatters(rule, now));
  return { rule, changes: inOrder(changes) };
};

// Skips or moves one Meeting, or puts it back, leaving the rule as it is.
export const changeOccurrence = (
  recurrence: MeetingRecurrence,
  occurrence: LocalDate,
  change: OccurrenceChange,
  now: Date,
): Result<MeetingRecurrence, OccurrenceChangeError> => {
  const { rule, changes } = recurrence;
  if (!isOccurrence(rule, occurrence)) return err("not-an-occurrence");
  const current = changes.find((existing) => existing.occurrence === occurrence);
  if (!endsAfter(startOf(rule, occurrence, current), now)) return err("occurrence-over");

  const others = changes.filter((existing) => existing.occurrence !== occurrence);
  const replacement = ((): ChangedOccurrence | undefined | "past" => {
    switch (change.kind) {
      case "as-scheduled":
        return undefined;
      case "skip":
        return { occurrence, kind: "skipped" };
      case "move":
        if (instantOf(change.date, change.time, rule.timeZone) <= now) return "past";
        // Moved to where the rule puts it anyway: as scheduled.
        if (change.date === occurrence && change.time === rule.time) return undefined;
        return { occurrence, kind: "moved", date: change.date, time: change.time };
    }
  })();
  if (replacement === "past") return err("move-to-past");

  const kept = others.filter(stillMatters(rule, now));
  const next = replacement ? [...kept, replacement] : kept;
  if (next.length > MAX_OCCURRENCE_CHANGES) return err("too-many-changes");
  return ok({ rule, changes: inOrder(next) });
};

export const toMeetingScheduleView = (recurrence: MeetingRecurrence, now: Date): MeetingScheduleView => ({
  cadence: recurrence.rule.cadence,
  time: recurrence.rule.time,
  timeZone: recurrence.rule.timeZone,
  firstOn: recurrence.rule.firstOn,
  upcoming: upcomingMeetings(recurrence, now),
});
