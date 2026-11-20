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

// A weekday's name in the reader's language.
export const formatWeekday = (weekday: Weekday, language: Language): string =>
  new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" }).format(
    // 2026-11-01 was a Sunday, and WEEKDAYS starts on Sunday.
    new Date(Date.UTC(2026, 10, 1 + WEEKDAYS.indexOf(weekday))),
  );

// A time on the Household's clock, written the reader's way (7:00 PM, 19:00).
export const formatLocalTime = (time: LocalTime, language: Language): string => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return new Intl.DateTimeFormat(language, { timeStyle: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(2026, 10, 1, hours, minutes)),
  );
};
