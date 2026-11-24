import { z } from "zod";
import { visibleText } from "./visible-text";

export const ImportantDateId = z.uuid().brand<"ImportantDateId">();
export type ImportantDateId = z.infer<typeof ImportantDateId>;

export const MAX_IMPORTANT_DATE_TITLE_LENGTH = 80;
export const MAX_IMPORTANT_DATES = 200;
export const EARLIEST_IMPORTANT_DATE_YEAR = 1900;
export const LATEST_IMPORTANT_DATE_YEAR = 2200;

export const LEAD_TIMES_IN_DAYS = [1, 3, 7, 14, 28] as const;
export const LeadTimeDays = z.literal(LEAD_TIMES_IN_DAYS);
export type LeadTimeDays = z.infer<typeof LeadTimeDays>;
export const DEFAULT_LEAD_TIME_DAYS = 14 satisfies LeadTimeDays;

export const isLeapYear = (year: number) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const isRealDay = ({ month, day, year }: { month: number; day: number; year?: number }) =>
  day <= (DAYS_IN_MONTH[month - 1] ?? 0) &&
  !(month === 2 && day === 29 && year !== undefined && !isLeapYear(year));

export const ImportantDateTitle = visibleText(MAX_IMPORTANT_DATE_TITLE_LENGTH);
const Month = z.number().int().min(1).max(12);
const Day = z.number().int().min(1).max(31);
const Year = z.number().int().min(EARLIEST_IMPORTANT_DATE_YEAR).max(LATEST_IMPORTANT_DATE_YEAR);

export const YEARLY_KINDS = ["birthday", "anniversary"] as const;

const yearly = {
  kind: z.enum(YEARLY_KINDS),
  title: ImportantDateTitle,
  month: Month,
  day: Day,
  year: Year.exactOptional(),
  leadTimeDays: LeadTimeDays,
};

const once = {
  kind: z.literal("custom"),
  title: ImportantDateTitle,
  month: Month,
  day: Day,
  year: Year,
  leadTimeDays: LeadTimeDays,
};

const YearlyImportantDate = z.object(yearly);
const OnceImportantDate = z.object(once);

export const NewImportantDate = z
  .discriminatedUnion("kind", [YearlyImportantDate, OnceImportantDate])
  .refine(isRealDay, { message: "A day that exists in that month" });
export type NewImportantDate = z.infer<typeof NewImportantDate>;

const leadTimeOrDefault = { leadTimeDays: LeadTimeDays.default(DEFAULT_LEAD_TIME_DAYS) };

export const ImportantDateToAdd = z
  .discriminatedUnion("kind", [
    YearlyImportantDate.extend(leadTimeOrDefault),
    OnceImportantDate.extend(leadTimeOrDefault),
  ])
  .refine(isRealDay, { message: "A day that exists in that month" });

export type ImportantDateKind = NewImportantDate["kind"];

export type ImportantDateOn =
  | Readonly<Omit<z.infer<typeof YearlyImportantDate>, "title" | "leadTimeDays">>
  | Readonly<Omit<z.infer<typeof OnceImportantDate>, "title" | "leadTimeDays">>;

export const ImportantDateView = z.discriminatedUnion("kind", [
  z.object({ id: ImportantDateId, ...yearly }),
  z.object({ id: ImportantDateId, ...once }),
]);
export type ImportantDateView = z.infer<typeof ImportantDateView>;

export const ImportantDateList = z.object({
  importantDates: z.array(ImportantDateView).readonly(),
});
export type ImportantDateList = z.infer<typeof ImportantDateList>;

const addedAt = z.iso.datetime();

export const ExportedImportantDate = z.discriminatedUnion("kind", [
  z.object({ id: ImportantDateId, ...yearly, addedAt }),
  z.object({ id: ImportantDateId, ...once, addedAt }),
]);
export type ExportedImportantDate = z.infer<typeof ExportedImportantDate>;

export type ImportantDateErrors = {
  readonly list: "household-not-set-up";
  readonly add: "household-not-set-up" | "too-many-important-dates";
  readonly edit: "household-not-set-up" | "important-date-not-found";
  readonly remove: "household-not-set-up" | "important-date-not-found";
};
