import { ImportantDateId, MAX_IMPORTANT_DATE_TITLE_LENGTH, type ImportantDateView } from "@kin/shared";
import {
  afterImportantDateCallFailed,
  afterImportantDatesLoadFailed,
  importantDateFrom,
  inCalendarOrder,
  type ImportantDateForm,
} from "./core";

const importantDateId = (n: number) =>
  ImportantDateId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`);

const form = (fields: Partial<ImportantDateForm> = {}): ImportantDateForm => ({
  kind: "birthday",
  title: "Mom",
  month: 3,
  day: "3",
  year: "",
  ...fields,
});

describe("importantDateFrom", () => {
  it("reads a birthday without its year", () => {
    expect(importantDateFrom(form({ title: "  Mom " }))).toEqual({
      ok: true,
      value: { kind: "birthday", title: "Mom", month: 3, day: 3 },
    });
  });

  it("reads a custom date with its year", () => {
    expect(importantDateFrom(form({ kind: "custom", title: "Moving day", month: 1, day: "9", year: " 2027 " }))).toEqual({
      ok: true,
      value: { kind: "custom", title: "Moving day", month: 1, day: 9, year: 2027 },
    });
  });

  it.each([
    ["no title", form({ title: "  " }), "importantDates.titleRequired"],
    ["a title past the limit", form({ title: "a".repeat(MAX_IMPORTANT_DATE_TITLE_LENGTH + 1) }), "importantDates.titleTooLong"],
    ["no month", form({ month: undefined }), "importantDates.dayInvalid"],
    ["a day the month doesn't have", form({ month: 4, day: "31" }), "importantDates.dayInvalid"],
    ["a day that isn't a number", form({ day: "3rd" }), "importantDates.dayInvalid"],
    ["29 February in a common year", form({ month: 2, day: "29", year: "2027" }), "importantDates.dayInvalid"],
    ["a custom date without its year", form({ kind: "custom", year: "" }), "importantDates.yearRequired"],
    ["a year that isn't one", form({ year: "19" }), "importantDates.yearInvalid"],
  ] as const)("refuses %s", (_, input, problem) => {
    expect(importantDateFrom(input)).toEqual({ ok: false, error: problem });
  });
});

describe("inCalendarOrder", () => {
  const mom: ImportantDateView = { id: importantDateId(1), kind: "birthday", title: "Mom", month: 3, day: 3 };
  const wedding: ImportantDateView = {
    id: importantDateId(2),
    kind: "anniversary",
    title: "Wedding",
    month: 12,
    day: 12,
    year: 2019,
  };
  const movedIn: ImportantDateView = {
    id: importantDateId(3),
    kind: "custom",
    title: "Moved in",
    month: 1,
    day: 9,
    year: 2026,
  };
  const moving: ImportantDateView = { ...movedIn, id: importantDateId(4), title: "Moving day", year: 2027 };

  it("puts the soonest first, and dates that won't come again last", () => {
    expect(inCalendarOrder([movedIn, mom, moving, wedding], "2026-11-21")).toEqual([
      { importantDate: wedding, nextOn: "2026-12-12" },
      { importantDate: moving, nextOn: "2027-01-09" },
      { importantDate: mom, nextOn: "2027-03-03" },
      { importantDate: movedIn, nextOn: undefined },
    ]);
  });
});

describe("afterImportantDatesLoadFailed", () => {
  it.each([
    ["unreachable", { kind: "load-failed" }],
    ["signed-out", { kind: "check-session" }],
    ["household-not-set-up", { kind: "check-session" }],
  ] as const)("after %s decides %o", (error, decision) => {
    expect(afterImportantDatesLoadFailed(error)).toEqual(decision);
  });
});

describe("afterImportantDateCallFailed", () => {
  it.each([
    ["unreachable", { kind: "stay", problem: "common.unreachable" }],
    ["too-many-important-dates", { kind: "stay", problem: "importantDates.tooMany" }],
    ["important-date-not-found", { kind: "reload" }],
    ["signed-out", { kind: "check-session" }],
    ["household-not-set-up", { kind: "check-session" }],
  ] as const)("after %s decides %o", (error, decision) => {
    expect(afterImportantDateCallFailed(error)).toEqual(decision);
  });
});
