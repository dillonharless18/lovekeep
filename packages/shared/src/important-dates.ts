import { z } from "zod";

export const ImportantDateId = z.uuid().brand<"ImportantDateId">();
export type ImportantDateId = z.infer<typeof ImportantDateId>;

export const MAX_IMPORTANT_DATE_TITLE_LENGTH = 80;
export const MAX_IMPORTANT_DATES = 200;
export const EARLIEST_IMPORTANT_DATE_YEAR = 1900;
export const LATEST_IMPORTANT_DATE_YEAR = 2200;

export const isLeapYear = (year: number) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const isRealDay = ({ month, day, year }: { month: number; day: number; year?: number | undefined }) =>
  day <= (DAYS_IN_MONTH[month - 1] ?? 0) &&
  !(month === 2 && day === 29 && year !== undefined && !isLeapYear(year));

const Title = z.string().trim().min(1).max(MAX_IMPORTANT_DATE_TITLE_LENGTH);
const Month = z.number().int().min(1).max(12);
const Day = z.number().int().min(1).max(31);
const Year = z.number().int().min(EARLIEST_IMPORTANT_DATE_YEAR).max(LATEST_IMPORTANT_DATE_YEAR);

export const YEARLY_KINDS = ["birthday", "anniversary"] as const;

const yearly = {
  kind: z.enum(YEARLY_KINDS),
  title: Title,
  month: Month,
  day: Day,
  year: Year.optional(),
};

const once = {
  kind: z.literal("custom"),
  title: Title,
  month: Month,
  day: Day,
  year: Year,
};

export const NewImportantDate = z
  .discriminatedUnion("kind", [z.object(yearly), z.object(once)])
  .refine(isRealDay, { message: "A day that exists in that month" });
export type NewImportantDate = z.infer<typeof NewImportantDate>;

export type ImportantDateKind = NewImportantDate["kind"];

type DayOfYear = { readonly month: number; readonly day: number };

export type ImportantDateOn =
  | (DayOfYear & { readonly kind: (typeof YEARLY_KINDS)[number]; readonly year?: number | undefined })
  | (DayOfYear & { readonly kind: "custom"; readonly year: number });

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
