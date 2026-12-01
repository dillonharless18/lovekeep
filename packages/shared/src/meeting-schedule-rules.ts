import { DAY_MS, MINUTE_MS, minutesIntoDay } from "./dates";
import {
  WEEKDAYS,
  type ChangedOccurrence,
  type LocalDate,
  type LocalTime,
  type MeetingCadence,
  type MeetingRule,
  type MeetingScheduleSetting,
  type MeetingScheduleView,
  type OccurrenceChange,
  type OccurrenceChangeError,
  type UpcomingMeeting,
  type Weekday,
} from "./meeting-schedule";
import { err, ok, type Result } from "./result";
import type { TimeZone } from "./time-zones";

export const MEETING_LENGTH_MINUTES = 60;
export const UPCOMING_MEETINGS = 8;
export const MAX_OCCURRENCE_CHANGES = 50;
export const MAX_DAYS_AHEAD = 366;

export type MeetingRecurrence = {
  readonly rule: MeetingRule;
  readonly changes: readonly ChangedOccurrence[];
};

const MEETING_LENGTH_MS = MEETING_LENGTH_MINUTES * MINUTE_MS;

const daysOf = (date: LocalDate): number => {
  const [year = 0, month = 1, day = 1] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / DAY_MS;
};

const dateOf = (days: number): LocalDate => new Date(days * DAY_MS).toISOString().slice(0, 10);

export const addDays = (date: LocalDate, days: number): LocalDate => dateOf(daysOf(date) + days);

export const daysBetween = (from: LocalDate, to: LocalDate): number => daysOf(to) - daysOf(from);

export const weekdayOf = (date: LocalDate): Weekday => {
  const weekday = WEEKDAYS[new Date(daysOf(date) * DAY_MS).getUTCDay()];
  if (!weekday) throw new Error(`No weekday for ${date}`);
  return weekday;
};

const weekdayIndex = (weekday: Weekday) => WEEKDAYS.indexOf(weekday);

const isAfter = (a: LocalDate, b: LocalDate) => daysOf(a) > daysOf(b);

const later = (a: LocalDate, b: LocalDate) => (isAfter(a, b) ? a : b);

const offsetFormats = new Map<string, Intl.DateTimeFormat>();

export const offsetMinutesAt = (timeZone: TimeZone, instant: Date): number => {
  let format = offsetFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" });
    offsetFormats.set(timeZone, format);
  }
  const name = format.formatToParts(instant).find(({ type }) => type === "timeZoneName")?.value;
  const match = name?.match(/^GMT([+-])(\d{2}):(\d{2})$/);
  // Intl writes UTC itself as a bare "GMT".
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3]);
  return match[1] === "-" ? -minutes : minutes;
};

export const localDateOf = (instant: Date, timeZone: TimeZone): LocalDate =>
  new Date(instant.getTime() + offsetMinutesAt(timeZone, instant) * MINUTE_MS)
    .toISOString()
    .slice(0, 10);

export const instantOf = (date: LocalDate, time: LocalTime, timeZone: TimeZone): Date => {
  const asIfUtc = daysOf(date) * DAY_MS + minutesIntoDay(time) * MINUTE_MS;
  const before = offsetMinutesAt(timeZone, new Date(asIfUtc - DAY_MS));
  const after = offsetMinutesAt(timeZone, new Date(asIfUtc + DAY_MS));
  const valid = [before, after]
    .map((offset) => asIfUtc - offset * MINUTE_MS)
    .filter((instant) => offsetMinutesAt(timeZone, new Date(instant)) * MINUTE_MS === asIfUtc - instant)
    .sort((a, b) => a - b);
  return new Date(valid[0] ?? asIfUtc - before * MINUTE_MS);
};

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

const MOST_DATES_WALKED = 600;

const ranOut = (): never => {
  throw new Error(`No Meeting date found within ${MOST_DATES_WALKED} steps`);
};

function* daysOnCadenceWeekday(cadence: MeetingCadence, from: LocalDate): Generator<LocalDate> {
  if (cadence.kind === "every-n-weeks") {
    const ahead = (weekdayIndex(cadence.weekday) - weekdayIndex(weekdayOf(from)) + 7) % 7;
    for (let weeks = 0; weeks < MOST_DATES_WALKED; weeks++) yield addDays(from, ahead + 7 * weeks);
    return ranOut();
  }
  const start = new Date(daysOf(from) * DAY_MS);
  for (let months = 0; months < MOST_DATES_WALKED; months++) {
    const date = nthWeekday(cadence, start.getUTCFullYear(), start.getUTCMonth() + months);
    if (!isAfter(from, date)) yield date;
  }
  return ranOut();
}

function* occurrencesFrom(rule: MeetingRule, from: LocalDate): Generator<LocalDate> {
  const start = later(from, rule.firstOn);
  if (rule.cadence.kind === "monthly") {
    yield* daysOnCadenceWeekday(rule.cadence, start);
    return;
  }
  const step = 7 * rule.cadence.interval;
  const steps = Math.ceil((daysOf(start) - daysOf(rule.firstOn)) / step);
  for (let walked = 0; walked < MOST_DATES_WALKED; walked++) yield addDays(rule.firstOn, (steps + walked) * step);
  return ranOut();
}

export const isOccurrence = (rule: MeetingRule, date: LocalDate): boolean => {
  const first = occurrencesFrom(rule, date).next();
  return !first.done && first.value === date;
};

const endsAfter = (start: Date, now: Date) => start.getTime() + MEETING_LENGTH_MS > now.getTime();

const heldAt = (rule: MeetingRule, occurrence: LocalDate, change: ChangedOccurrence | undefined) =>
  change?.kind === "moved"
    ? { date: change.date, time: change.time }
    : { date: occurrence, time: rule.time };

const startOf = (
  rule: MeetingRule,
  timeZone: TimeZone,
  occurrence: LocalDate,
  change: ChangedOccurrence | undefined,
) => {
  const { date, time } = heldAt(rule, occurrence, change);
  return instantOf(date, time, timeZone);
};

const stillMatters = (rule: MeetingRule, timeZone: TimeZone, now: Date) => (change: ChangedOccurrence) =>
  endsAfter(instantOf(change.occurrence, rule.time, timeZone), now) ||
  endsAfter(startOf(rule, timeZone, change.occurrence, change), now);

const inOrder = (changes: readonly ChangedOccurrence[]) =>
  [...changes].sort((a, b) => (a.occurrence < b.occurrence ? -1 : 1));

const lastDayAllowed = (timeZone: TimeZone, now: Date) => addDays(localDateOf(now, timeZone), MAX_DAYS_AHEAD);

export const upcomingMeetings = (
  recurrence: MeetingRecurrence,
  timeZone: TimeZone,
  now: Date,
  count: number = UPCOMING_MEETINGS,
): readonly UpcomingMeeting[] => {
  const { rule, changes } = recurrence;
  const changeOn = new Map(changes.map((change) => [change.occurrence, change]));
  const yesterday = addDays(localDateOf(now, timeZone), -1);

  const candidates = new Set<LocalDate>(changes.map(({ occurrence }) => occurrence));
  let unchanged = 0;
  for (const date of occurrencesFrom(rule, yesterday)) {
    candidates.add(date);
    if (!changeOn.has(date)) unchanged++;
    if (unchanged >= count + 1) break;
  }

  return [...candidates]
    .map((occurrence) => {
      const change = changeOn.get(occurrence);
      const { date, time } = heldAt(rule, occurrence, change);
      const startsAt = instantOf(date, time, timeZone);
      const status = change?.kind === "skipped" ? "skipped" : change ? "moved" : "scheduled";
      return { occurrence, date, time, startsAt, status } as const;
    })
    .filter(({ startsAt }) => endsAfter(startsAt, now))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .slice(0, count)
    .map((meeting) => ({ ...meeting, startsAt: meeting.startsAt.toISOString() }));
};

export const nextMeeting = (
  recurrence: MeetingRecurrence,
  timeZone: TimeZone,
  now: Date,
): UpcomingMeeting | undefined =>
  upcomingMeetings(recurrence, timeZone, now).find(({ status }) => status !== "skipped");

const DAYS_FROM_MONDAY_TO_1970 = 3;

const mondayWeekOf = (date: LocalDate) => Math.floor((daysOf(date) + DAYS_FROM_MONDAY_TO_1970) / 7);

const monthOf = (date: LocalDate) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));

const DAYS_SEARCHED_FOR_THE_LAST_MEETING = 42;

const lastMeetingStarted = (
  rule: MeetingRule,
  timeZone: TimeZone,
  today: LocalDate,
  now: Date,
): LocalDate | undefined => {
  for (let daysBack = 0; daysBack <= DAYS_SEARCHED_FOR_THE_LAST_MEETING; daysBack++) {
    const date = addDays(today, -daysBack);
    if (isOccurrence(rule, date) && instantOf(date, rule.time, timeZone) <= now) return date;
  }
  return undefined;
};

const isAWholePeriodAfter = (last: LocalDate, cadence: MeetingCadence) => (date: LocalDate) => {
  if (cadence.kind === "monthly") return monthOf(date) > monthOf(last);
  const weeks = mondayWeekOf(date) - mondayWeekOf(last);
  return weeks >= cadence.interval && weeks % cadence.interval === 0;
};

const anyDate = () => true;

const lastStartedBefore = (
  rule: MeetingRule,
  timeZone: TimeZone,
  today: LocalDate,
  now: Date,
): LocalDate | undefined => {
  const underTheRule = lastMeetingStarted(rule, timeZone, today, now);
  const carried = rule.lastStartedOn;
  return underTheRule && carried ? later(underTheRule, carried) : (underTheRule ?? carried);
};

const firstMeetingOf = (input: {
  readonly setting: MeetingScheduleSetting;
  readonly timeZone: TimeZone;
  readonly lastStartedOn: LocalDate | undefined;
  readonly today: LocalDate;
  readonly now: Date;
}): LocalDate => {
  const { setting, timeZone, lastStartedOn, today, now } = input;
  const startsOn = later(setting.startsOn ?? today, today);
  const farEnoughOn =
    lastStartedOn && setting.startsOn === undefined ? isAWholePeriodAfter(lastStartedOn, setting.cadence) : anyDate;
  for (const date of daysOnCadenceWeekday(setting.cadence, startsOn)) {
    if (farEnoughOn(date) && instantOf(date, setting.time, timeZone) > now) return date;
  }
  return ranOut();
};

const sameCadence = (a: MeetingCadence, b: MeetingCadence) =>
  a.weekday === b.weekday &&
  (a.kind === "monthly"
    ? b.kind === "monthly" && a.week === b.week
    : b.kind === "every-n-weeks" && a.interval === b.interval);

const isAlreadySet = (rule: MeetingRule, setting: MeetingScheduleSetting) =>
  setting.startsOn === undefined &&
  sameCadence(rule.cadence, setting.cadence) &&
  rule.time === setting.time;

const ruleFor = (input: {
  readonly existing: MeetingRecurrence | undefined;
  readonly setting: MeetingScheduleSetting;
  readonly timeZone: TimeZone;
  readonly now: Date;
}): Result<MeetingRule, "too-far-ahead"> => {
  const { setting, timeZone, existing, now } = input;
  if (existing && isAlreadySet(existing.rule, setting)) return ok(existing.rule);
  const lastDay = lastDayAllowed(timeZone, now);
  if (setting.startsOn !== undefined && isAfter(setting.startsOn, lastDay)) return err("too-far-ahead");
  const today = localDateOf(now, timeZone);
  const lastStartedOn = existing && lastStartedBefore(existing.rule, timeZone, today, now);
  const firstOn = firstMeetingOf({ setting, timeZone, lastStartedOn, today, now });
  if (isAfter(firstOn, lastDay)) return err("too-far-ahead");
  return ok({
    cadence: setting.cadence,
    time: setting.time,
    firstOn,
    ...(lastStartedOn ? { lastStartedOn } : {}),
  });
};

export const setRecurrence = (input: {
  readonly existing: MeetingRecurrence | undefined;
  readonly setting: MeetingScheduleSetting;
  readonly timeZone: TimeZone;
  readonly now: Date;
}): Result<MeetingRecurrence, "too-far-ahead"> => {
  const { existing, timeZone, now } = input;
  const decided = ruleFor(input);
  if (!decided.ok) return decided;
  const rule = decided.value;
  const changes = (existing?.changes ?? [])
    .filter(({ occurrence }) => isOccurrence(rule, occurrence))
    .filter(stillMatters(rule, timeZone, now));
  return ok({ rule, changes: inOrder(changes) });
};

const goesBeyond = (lastDay: LocalDate, occurrence: LocalDate, change: OccurrenceChange) =>
  isAfter(occurrence, lastDay) || (change.kind === "move" && isAfter(change.date, lastDay));

const replacementFor = (
  rule: MeetingRule,
  timeZone: TimeZone,
  occurrence: LocalDate,
  change: OccurrenceChange,
  now: Date,
): ChangedOccurrence | undefined | "past" => {
  switch (change.kind) {
    case "as-scheduled":
      return undefined;
    case "skip":
      return { occurrence, kind: "skipped" };
    case "move":
      if (instantOf(change.date, change.time, timeZone) <= now) return "past";
      if (change.date === occurrence && change.time === rule.time) return undefined;
      return { occurrence, kind: "moved", date: change.date, time: change.time };
  }
};

export const changeOccurrence = (
  recurrence: MeetingRecurrence,
  timeZone: TimeZone,
  occurrence: LocalDate,
  change: OccurrenceChange,
  now: Date,
): Result<MeetingRecurrence, OccurrenceChangeError> => {
  const { rule, changes } = recurrence;
  if (goesBeyond(lastDayAllowed(timeZone, now), occurrence, change)) return err("too-far-ahead");
  if (!isOccurrence(rule, occurrence)) return err("not-an-occurrence");
  const current = changes.find((existing) => existing.occurrence === occurrence);
  if (!endsAfter(startOf(rule, timeZone, occurrence, current), now)) return err("occurrence-over");

  const replacement = replacementFor(rule, timeZone, occurrence, change, now);
  if (replacement === "past") return err("move-to-past");

  const kept = changes
    .filter((existing) => existing.occurrence !== occurrence)
    .filter(stillMatters(rule, timeZone, now));
  const next = replacement ? [...kept, replacement] : kept;
  if (next.length > MAX_OCCURRENCE_CHANGES) return err("too-many-changes");
  return ok({ rule, changes: inOrder(next) });
};

export const toMeetingScheduleView = (
  recurrence: MeetingRecurrence,
  timeZone: TimeZone,
  now: Date,
): MeetingScheduleView => ({
  cadence: recurrence.rule.cadence,
  time: recurrence.rule.time,
  timeZone,
  firstOn: recurrence.rule.firstOn,
  upcoming: upcomingMeetings(recurrence, timeZone, now),
});
