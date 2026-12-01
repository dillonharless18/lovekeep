import {
  addDays,
  EARLIEST_IMPORTANT_DATE_YEAR,
  err,
  formatDayOfYear,
  ImportantDateTitle,
  LATEST_IMPORTANT_DATE_YEAR,
  MAX_IMPORTANT_DATE_TITLE_LENGTH,
  NewImportantDate,
  nextOccurrence,
  ok,
  type ImportantDateErrors,
  type ImportantDateKind,
  type ImportantDateView,
  type Language,
  type LeadTimeDays,
  type LocalDate,
  type Result,
} from "@kin/shared";
import type { Translate } from "../i18n";
import type { ListDecision } from "../lists/core";
import type { RequestFailure } from "../session/core";

export type ListImportantDatesError = ImportantDateErrors["list"] | RequestFailure;
export type AddImportantDateError = ImportantDateErrors["add"] | RequestFailure;
export type EditImportantDateError = ImportantDateErrors["edit"] | RequestFailure;
export type RemoveImportantDateError = ImportantDateErrors["remove"] | RequestFailure;
export type ImportantDateCallError =
  | ListImportantDatesError
  | AddImportantDateError
  | EditImportantDateError
  | RemoveImportantDateError;

export type ImportantDateFormProblem =
  | "importantDates.titleRequired"
  | "importantDates.titleTooLong"
  | "importantDates.titleInvalid"
  | "importantDates.dayInvalid"
  | "importantDates.yearRequired"
  | "importantDates.yearInvalid";

export type ImportantDateProblem =
  | ImportantDateFormProblem
  | "importantDates.tooMany"
  | "importantDates.gone"
  | "common.unreachable";

export type ImportantDateForm = {
  readonly kind: ImportantDateKind;
  readonly title: string;
  readonly month: number | undefined;
  readonly day: string;
  readonly year: string;
  readonly leadTimeDays: LeadTimeDays;
};

const wholeNumberIn = (text: string) => (/^\d+$/.test(text) ? Number(text) : undefined);

const isPlausibleYear = (year: number | undefined): year is number =>
  year !== undefined && year >= EARLIEST_IMPORTANT_DATE_YEAR && year <= LATEST_IMPORTANT_DATE_YEAR;

const titleProblemOf = (title: string): ImportantDateFormProblem | undefined => {
  if (title.length === 0) return "importantDates.titleRequired";
  if (title.length > MAX_IMPORTANT_DATE_TITLE_LENGTH) return "importantDates.titleTooLong";
  if (!ImportantDateTitle.safeParse(title).success) return "importantDates.titleInvalid";
  return undefined;
};

const yearOf = (form: ImportantDateForm): Result<number | undefined, ImportantDateFormProblem> => {
  const yearText = form.year.trim();
  if (yearText.length === 0) return form.kind === "custom" ? err("importantDates.yearRequired") : ok(undefined);
  const year = wholeNumberIn(yearText);
  return isPlausibleYear(year) ? ok(year) : err("importantDates.yearInvalid");
};

export const importantDateFrom = (
  form: ImportantDateForm,
): Result<NewImportantDate, ImportantDateFormProblem> => {
  const title = form.title.trim();
  const titleProblem = titleProblemOf(title);
  if (titleProblem) return err(titleProblem);
  const checkedYear = yearOf(form);
  if (!checkedYear.ok) return checkedYear;

  const parsed = NewImportantDate.safeParse({
    kind: form.kind,
    title,
    month: form.month,
    day: wholeNumberIn(form.day.trim()),
    ...(checkedYear.value === undefined ? {} : { year: checkedYear.value }),
    leadTimeDays: form.leadTimeDays,
  });
  return parsed.success ? ok(parsed.data) : err("importantDates.dayInvalid");
};

export type DatedImportantDate = {
  readonly importantDate: ImportantDateView;
  readonly nextOn: LocalDate | undefined;
};

export const inCalendarOrder = (
  importantDates: readonly ImportantDateView[],
  today: LocalDate,
): readonly DatedImportantDate[] => {
  const dated = importantDates.map((importantDate) => ({
    importantDate,
    nextOn: nextOccurrence(importantDate, today),
  }));
  const upcoming = dated.filter(({ nextOn }) => nextOn !== undefined);
  const passed = dated.filter(({ nextOn }) => nextOn === undefined);
  return [...upcoming.sort((a, b) => (a.nextOn ?? "").localeCompare(b.nextOn ?? "")), ...passed];
};

export const whenItFalls = (
  importantDate: ImportantDateView,
  language: Language,
  t: Translate,
): string => {
  const kind = t(`importantDates.kinds.${importantDate.kind}`);
  if (importantDate.kind === "custom") {
    return t("importantDates.once", { kind, day: formatDayOfYear(importantDate, language) });
  }
  const day = formatDayOfYear({ month: importantDate.month, day: importantDate.day }, language);
  return importantDate.year === undefined
    ? t("importantDates.yearly", { kind, day })
    : t("importantDates.yearlySince", { kind, day, year: importantDate.year });
};

export type ImportantDateStatus = { readonly kind: "passed" | "reminded"; readonly text: string };

export const statusOf = (
  { importantDate, nextOn }: DatedImportantDate,
  today: LocalDate,
  t: Translate,
): ImportantDateStatus => {
  if (nextOn === undefined) return { kind: "passed", text: t("importantDates.passed") };
  if (addDays(nextOn, -importantDate.leadTimeDays) < today) {
    return { kind: "reminded", text: t("importantDates.remindersDayOfOnly") };
  }
  return {
    kind: "reminded",
    text: t("importantDates.reminders", { leadTime: t(`importantDates.leadTimes.${importantDate.leadTimeDays}`) }),
  };
};

export type ImportantDatesDecision = ListDecision<
  "common.unreachable" | "importantDates.tooMany" | "importantDates.gone"
>;

export const goneCountsAsRemoved = (
  removed: Result<void, RemoveImportantDateError>,
): Result<void, RemoveImportantDateError> =>
  !removed.ok && removed.error === "important-date-not-found" ? ok(undefined) : removed;

export const afterImportantDatesLoadFailed = (
  error: ListImportantDatesError,
): ImportantDatesDecision => {
  switch (error) {
    case "unreachable":
      return { kind: "load-failed" };
    case "signed-out":
    case "household-not-set-up":
      return { kind: "check-session" };
  }
};

export const afterImportantDateCallFailed = (
  error: ImportantDateCallError,
): ImportantDatesDecision => {
  switch (error) {
    case "unreachable":
      return { kind: "stay", problem: "common.unreachable" };
    case "too-many-important-dates":
      return { kind: "stay", problem: "importantDates.tooMany" };
    case "important-date-not-found":
      return { kind: "reload", problem: "importantDates.gone" };
    case "signed-out":
    case "household-not-set-up":
      return { kind: "check-session" };
  }
};
