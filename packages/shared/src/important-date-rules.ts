import { isLeapYear, type ImportantDateOn } from "./important-dates";
import type { LocalDate } from "./meeting-schedule";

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
