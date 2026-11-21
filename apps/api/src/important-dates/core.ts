import {
  err,
  MAX_IMPORTANT_DATES,
  ok,
  type ExportedImportantDate,
  type ImportantDateId,
  type ImportantDateList,
  type ImportantDateView,
  type NewImportantDate,
  type Result,
} from "@kin/shared";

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
): Result<ImportantDateId, "important-date-not-found"> =>
  findIn(importantDates, id) ? ok(id) : err("important-date-not-found");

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
