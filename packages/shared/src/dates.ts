import type { Language } from "./i18n";
import { WEEKDAYS, type LocalTime, type Weekday } from "./meeting-schedule";

// Dates and times are always formatted for the reader's language and the
// Household's time zone, never assembled by hand.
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
