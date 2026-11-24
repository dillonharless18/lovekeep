import { isLeapYear, LEAD_TIMES_IN_DAYS, type ImportantDateOn } from "./important-dates";
import type { LocalDate } from "./meeting-schedule";
import { addDays } from "./meeting-schedule-rules";

const twoDigits = (n: number) => String(n).padStart(2, "0");

const dateIn = (year: number, { month, day }: ImportantDateOn): LocalDate => {
  const dayThatYear = month === 2 && day === 29 && !isLeapYear(year) ? 28 : day;
  return `${String(year).padStart(4, "0")}-${twoDigits(month)}-${twoDigits(dayThatYear)}`;
};

const yearOf = (date: LocalDate) => Number(date.slice(0, 4));

export const nextOccurrence = (date: ImportantDateOn, today: LocalDate): LocalDate | undefined => {
  if (date.kind === "custom") {
    const on = dateIn(date.year, date);
    return on >= today ? on : undefined;
  }
  const year = Math.max(yearOf(today), date.year ?? 0);
  const on = dateIn(year, date);
  return on >= today ? on : dateIn(year + 1, date);
};

export const UPCOMING_IMPORTANT_DATES_DAYS = Math.max(...LEAD_TIMES_IN_DAYS);

export type Upcoming<T> = { readonly importantDate: T; readonly on: LocalDate };

export const upcomingImportantDates = <T extends ImportantDateOn>(
  importantDates: readonly T[],
  today: LocalDate,
): readonly Upcoming<T>[] => {
  const lastDay = addDays(today, UPCOMING_IMPORTANT_DATES_DAYS);
  return importantDates
    .flatMap((importantDate) => {
      const on = nextOccurrence(importantDate, today);
      return on !== undefined && on <= lastDay ? [{ importantDate, on }] : [];
    })
    .sort((a, b) => a.on.localeCompare(b.on));
};
