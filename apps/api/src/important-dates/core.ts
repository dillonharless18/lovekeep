import {
  addDays,
  DAY_MS,
  err,
  fillTemplate,
  formatWeekdayAndDay,
  instantOf,
  MAX_IMPORTANT_DATES,
  nextOccurrence,
  ok,
  onePerLanguage,
  todayFor,
  translations,
  type ExportedImportantDate,
  type ImportantDateId,
  type ImportantDateList,
  type ImportantDateView,
  type Language,
  type LocalDate,
  type LocalTime,
  type NewImportantDate,
  type Result,
  type TimeZone,
} from "@lovekeep/shared";
import type { Household } from "../households/core";
import type { PushNotification, Reminder, ReminderRequest } from "../reminders/core";

export type ImportantDate = Readonly<NewImportantDate> & {
  readonly id: ImportantDateId;
  readonly addedAt: Date;
};

export type ImportantDateWriteOutcome = "matched" | "missed";

const inOrderAdded = (importantDates: readonly ImportantDate[]): readonly ImportantDate[] =>
  [...importantDates].sort(
    (a, b) => a.addedAt.getTime() - b.addedAt.getTime() || a.id.localeCompare(b.id),
  );

export const toImportantDateView = ({ addedAt, ...view }: ImportantDate): ImportantDateView => view;

export const toImportantDateList = (importantDates: readonly ImportantDate[]): ImportantDateList => ({
  importantDates: inOrderAdded(importantDates).map(toImportantDateView),
});

export type ImportantDateAddition = {
  readonly importantDate: ImportantDate;
  readonly householdHoldsAtMost: number;
};

export const addImportantDate = (input: {
  readonly importantDates: readonly ImportantDate[];
  readonly id: ImportantDateId;
  readonly now: Date;
  readonly importantDate: NewImportantDate;
}): Result<ImportantDateAddition, "too-many-important-dates"> => {
  const { importantDates, id, now, importantDate } = input;
  if (importantDates.length >= MAX_IMPORTANT_DATES) return err("too-many-important-dates");
  return ok({
    importantDate: { ...importantDate, id, addedAt: now },
    householdHoldsAtMost: MAX_IMPORTANT_DATES,
  });
};

export const afterImportantDateStored = (
  stored: Result<void, "too-many-important-dates">,
  importantDate: ImportantDate,
): Result<ImportantDateView, "too-many-important-dates"> =>
  stored.ok ? ok(toImportantDateView(importantDate)) : stored;

const findIn = (importantDates: readonly ImportantDate[], id: ImportantDateId) =>
  importantDates.find((importantDate) => importantDate.id === id);

export const editImportantDate = (
  importantDates: readonly ImportantDate[],
  id: ImportantDateId,
  replacement: NewImportantDate,
): Result<ImportantDate, "important-date-not-found"> => {
  const existing = findIn(importantDates, id);
  if (!existing) return err("important-date-not-found");
  return ok({ ...replacement, id, addedAt: existing.addedAt });
};

export const afterImportantDateReplaced = (
  outcome: ImportantDateWriteOutcome,
  importantDate: ImportantDate,
): Result<ImportantDateView, "important-date-not-found"> =>
  outcome === "matched" ? ok(toImportantDateView(importantDate)) : err("important-date-not-found");

export const removeImportantDate = (
  importantDates: readonly ImportantDate[],
  id: ImportantDateId,
): Result<ImportantDate, "important-date-not-found"> => {
  const existing = findIn(importantDates, id);
  return existing ? ok(existing) : err("important-date-not-found");
};

export const afterImportantDateRemoved = (
  outcome: ImportantDateWriteOutcome,
): Result<void, "important-date-not-found"> =>
  outcome === "matched" ? ok(undefined) : err("important-date-not-found");

export const importantDatesExport = (
  importantDates: readonly ImportantDate[],
): ExportedImportantDate[] =>
  inOrderAdded(importantDates).map((importantDate) => ({
    ...toImportantDateView(importantDate),
    addedAt: importantDate.addedAt.toISOString(),
  }));

export const IMPORTANT_DATE_REMINDERS_AT: LocalTime = "09:00";
export const OCCURRENCES_REMINDED_AHEAD = 2;

const REMINDER_MOMENTS = ["lead-time", "day-of"] as const;
type ReminderMoment = (typeof REMINDER_MOMENTS)[number];

type RemindedHousehold = Pick<Household, "timeZone" | "language">;

export type ImportantDateReminders = {
  readonly cancelStartingWith: string;
  readonly schedule: readonly ReminderRequest[];
};

type PlannedReminder = {
  readonly key: string;
  readonly remindOn: LocalDate;
  readonly notification: PushNotification;
  readonly sendsOnceUntil: Date;
};

export const DAYS_A_SENT_REMINDER_STAYS_SENT = 2;

const occurrencesFrom = (
  importantDate: ImportantDate,
  from: LocalDate,
  count: number,
): readonly LocalDate[] => {
  if (count === 0) return [];
  const on = nextOccurrence(importantDate, from);
  return on === undefined ? [] : [on, ...occurrencesFrom(importantDate, addDays(on, 1), count - 1)];
};

export const IMPORTANT_DATE_REMINDER_KEYS = "important-date:";

export const importantDateReminderKeyPrefix = (id: ImportantDateId) => `${IMPORTANT_DATE_REMINDER_KEYS}${id}:`;

const remindedOn = (importantDate: ImportantDate, on: LocalDate, moment: ReminderMoment): LocalDate =>
  moment === "day-of" ? on : addDays(on, -importantDate.leadTimeDays);

const relativeTimeFormatIn = onePerLanguage((language) => new Intl.RelativeTimeFormat(language, { numeric: "always" }));

const leadTimeIn = (days: number, language: Language) => {
  const relative = relativeTimeFormatIn(language);
  return days % 7 === 0 ? relative.format(days / 7, "week") : relative.format(days, "day");
};

const notificationFor = (
  importantDate: ImportantDate,
  on: LocalDate,
  moment: ReminderMoment,
  language: Language,
): PushNotification => {
  const strings = translations[language].importantDateReminders;
  const kind = translations[language].importantDates.kinds[importantDate.kind];
  const body =
    moment === "day-of"
      ? fillTemplate(strings.dayOf, { kind })
      : fillTemplate(strings.leadTime, {
          kind,
          when: leadTimeIn(importantDate.leadTimeDays, language),
          day: formatWeekdayAndDay(on, language),
        });
  return { title: importantDate.title, body };
};

const plannedReminders = (
  importantDate: ImportantDate,
  household: RemindedHousehold,
  from: LocalDate,
  occurrences: number,
): readonly PlannedReminder[] =>
  occurrencesFrom(importantDate, from, occurrences).flatMap((on) =>
    REMINDER_MOMENTS.map((moment) => ({
      key: `${importantDateReminderKeyPrefix(importantDate.id)}${on}:${moment}`,
      remindOn: remindedOn(importantDate, on, moment),
      notification: notificationFor(importantDate, on, moment, household.language),
      sendsOnceUntil: instantOf(addDays(on, DAYS_A_SENT_REMINDER_STAYS_SENT), "00:00", household.timeZone),
    })),
  );

const dueAtIn = (timeZone: TimeZone, planned: PlannedReminder) =>
  instantOf(planned.remindOn, IMPORTANT_DATE_REMINDERS_AT, timeZone);

const isAfter = (now: Date) => (instant: Date) => instant.getTime() > now.getTime();

const householdReminder = (planned: PlannedReminder, dueAt: Date): ReminderRequest => ({
  key: planned.key,
  for: { kind: "household" },
  dueAt,
  notification: planned.notification,
  sendsOnceUntil: planned.sendsOnceUntil,
});

export const importantDateReminders = (
  importantDate: ImportantDate,
  household: RemindedHousehold,
  now: Date,
): ImportantDateReminders => ({
  cancelStartingWith: importantDateReminderKeyPrefix(importantDate.id),
  schedule: plannedReminders(importantDate, household, todayFor(household, now), OCCURRENCES_REMINDED_AHEAD)
    .map((planned) => householdReminder(planned, dueAtIn(household.timeZone, planned)))
    .filter((reminder) => isAfter(now)(reminder.dueAt)),
});

const DAYS_A_PENDING_REMINDER_CAN_TRAIL_TODAY = 2;

const followingZone = (
  importantDate: ImportantDate,
  pending: readonly Pick<Reminder, "key" | "dueAt">[],
  household: RemindedHousehold,
  now: Date,
): readonly ReminderRequest[] => {
  const from = addDays(todayFor(household, now), -DAYS_A_PENDING_REMINDER_CAN_TRAIL_TODAY);
  const planned = plannedReminders(importantDate, household, from, OCCURRENCES_REMINDED_AHEAD + 1);
  const keyPrefix = importantDateReminderKeyPrefix(importantDate.id);
  return pending.flatMap(({ key, dueAt }) => {
    if (!key.startsWith(keyPrefix)) return [];
    const plan = planned.find((each) => each.key === key);
    if (!plan) return [];
    const inThisZone = dueAtIn(household.timeZone, plan);
    const alreadyDue = !isAfter(now)(inThisZone) && !isAfter(now)(dueAt);
    if (alreadyDue || inThisZone.getTime() === dueAt.getTime()) return [];
    return [householdReminder(plan, isAfter(now)(inThisZone) ? inThisZone : now)];
  });
};

export const remindersFollowingZone = (input: {
  readonly importantDates: readonly ImportantDate[];
  readonly pending: readonly Pick<Reminder, "key" | "dueAt">[];
  readonly household: RemindedHousehold;
  readonly now: Date;
}): readonly ReminderRequest[] =>
  input.importantDates.flatMap((importantDate) =>
    followingZone(importantDate, input.pending, input.household, input.now),
  );

type HeldReminder = Pick<Reminder, "key" | "dueAt" | "notification" | "sendsOnceUntil">;

const sameInstant = (a: Date | undefined, b: Date | undefined) => a?.getTime() === b?.getTime();

const heldAsPlanned = (pending: readonly HeldReminder[]) => (request: ReminderRequest) =>
  pending.some(
    (held) =>
      held.key === request.key &&
      sameInstant(held.dueAt, request.dueAt) &&
      sameInstant(held.sendsOnceUntil, request.sendsOnceUntil) &&
      held.notification.title === request.notification.title &&
      held.notification.body === request.notification.body,
  );

export const remindersToTopUp = (input: {
  readonly importantDates: readonly ImportantDate[];
  readonly pending: readonly HeldReminder[];
  readonly household: RemindedHousehold;
  readonly now: Date;
}): readonly ReminderRequest[] => {
  const moved = remindersFollowingZone(input);
  const isMoved = (request: ReminderRequest) => moved.some(({ key }) => key === request.key);
  const missing = input.importantDates
    .flatMap((importantDate) => importantDateReminders(importantDate, input.household, input.now).schedule)
    .filter((request) => !heldAsPlanned(input.pending)(request) && !isMoved(request));
  return [...moved, ...missing];
};

export const TOP_UP_EVERY_MS = DAY_MS;

export const topUpIsDue = (lastToppedUpAt: Date | undefined, now: Date) =>
  lastToppedUpAt === undefined || now.getTime() - lastToppedUpAt.getTime() >= TOP_UP_EVERY_MS;

const WHAT_A_MEMBER_CHANGES: Record<keyof NewImportantDate, true> = {
  kind: true,
  title: true,
  month: true,
  day: true,
  year: true,
  leadTimeDays: true,
};

const unchangedSince = (reminded: ImportantDate, stored: ImportantDate) =>
  (Object.keys(WHAT_A_MEMBER_CHANGES) as (keyof NewImportantDate)[]).every(
    (field) => reminded[field] === stored[field],
  );

export type RemindersToRedo = {
  readonly cancelStartingWith: readonly string[];
  readonly replaceFrom: readonly ImportantDate[];
};

export const remindersToRedo = (
  reminded: readonly ImportantDate[],
  held: readonly ImportantDate[],
): RemindersToRedo => ({
  cancelStartingWith: reminded
    .filter(({ id }) => !findIn(held, id))
    .map(({ id }) => importantDateReminderKeyPrefix(id)),
  replaceFrom: reminded.flatMap((importantDate) => {
    const stored = findIn(held, importantDate.id);
    return stored && !unchangedSince(importantDate, stored) ? [stored] : [];
  }),
});

export const keepsScheduling = (scheduled: Result<void, "member-not-in-household" | "household-gone">) =>
  scheduled.ok;
