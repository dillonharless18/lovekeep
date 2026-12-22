import type { Language } from "./i18n";
import { WEEKDAYS, type LocalDate, type LocalTime, type Weekday } from "./meeting-schedule";
import type { TimeZone } from "./time-zones";

export const formatDateTime = (
  date: Date,
  options: { readonly language: Language; readonly timeZone: string },
): string =>
  new Intl.DateTimeFormat(options.language, {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: options.timeZone,
  }).format(date);

export const MINUTE_MS = 60_000;
export const DAY_MS = 86_400_000;

export const minutesIntoDay = (time: LocalTime): number => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const A_SUNDAY = Date.UTC(2026, 10, 1);

export const formatWeekday = (weekday: Weekday, language: Language): string =>
  new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" }).format(
    new Date(A_SUNDAY + WEEKDAYS.indexOf(weekday) * DAY_MS),
  );

export const formatLocalTime = (time: LocalTime, language: Language): string =>
  new Intl.DateTimeFormat(language, { timeStyle: "short", timeZone: "UTC" }).format(
    new Date(A_SUNDAY + minutesIntoDay(time) * MINUTE_MS),
  );

const A_LEAP_YEAR = 2000;

export const formatDayOfYear = (
  on: { readonly month: number; readonly day: number; readonly year?: number },
  language: Language,
): string =>
  new Intl.DateTimeFormat(language, {
    month: "long",
    day: "numeric",
    ...(on.year === undefined ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(new Date(Date.UTC(on.year ?? A_LEAP_YEAR, on.month - 1, on.day)));

export const onePerLanguage = <T>(make: (language: Language) => T): ((language: Language) => T) => {
  const made = new Map<Language, T>();
  return (language) => {
    const existing = made.get(language);
    if (existing !== undefined) return existing;
    const fresh = make(language);
    made.set(language, fresh);
    return fresh;
  };
};

const weekdayAndDayFormatIn = onePerLanguage(
  (language) => new Intl.DateTimeFormat(language, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }),
);

export const formatWeekdayAndDay = (on: LocalDate, language: Language): string =>
  weekdayAndDayFormatIn(language).format(new Date(`${on}T00:00:00.000Z`));

const weekdayDayAndYearFormatIn = onePerLanguage(
  (language) => new Intl.DateTimeFormat(language, { dateStyle: "full", timeZone: "UTC" }),
);

export const formatWeekdayDayAndYear = (on: LocalDate, language: Language): string =>
  weekdayDayAndYearFormatIn(language).format(new Date(`${on}T00:00:00.000Z`));

const weekdayDayAndTimeFormatsIn = onePerLanguage(() => new Map<TimeZone, Intl.DateTimeFormat>());

export const formatWeekdayDayAndTime = (instant: Date, timeZone: TimeZone, language: Language): string => {
  const formats = weekdayDayAndTimeFormatsIn(language);
  const format =
    formats.get(timeZone) ??
    new Intl.DateTimeFormat(language, {
      weekday: "long",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    });
  formats.set(timeZone, format);
  return format.format(instant);
};

export const formatDayOf = (instant: Date, timeZone: TimeZone, language: Language): string =>
  new Intl.DateTimeFormat(language, { dateStyle: "full", timeZone }).format(instant);

export const formatMonth = (month: number, language: Language): string =>
  new Intl.DateTimeFormat(language, { month: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(A_LEAP_YEAR, month - 1, 1)),
  );
