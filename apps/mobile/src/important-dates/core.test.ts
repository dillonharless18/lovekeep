import {
  DEFAULT_LEAD_TIME_DAYS,
  ImportantDateId,
  MAX_IMPORTANT_DATE_TITLE_LENGTH,
  type ImportantDateView,
} from "@kin/shared";
import {
  afterImportantDateCallFailed,
  afterImportantDatesLoadFailed,
  goneCountsAsRemoved,
  importantDateFrom,
  inCalendarOrder,
  statusOf,
  whenItFalls,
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
  leadTimeDays: DEFAULT_LEAD_TIME_DAYS,
  ...fields,
});

describe("importantDateFrom", () => {
  it("reads a birthday without its year", () => {
    expect(importantDateFrom(form({ title: "  Mom " }))).toEqual({
      ok: true,
      value: { kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 },
    });
  });

  it("reads a custom date with its year", () => {
    expect(importantDateFrom(form({ kind: "custom", title: "Moving day", month: 1, day: "9", year: " 2027 " }))).toEqual({
      ok: true,
      value: { kind: "custom", title: "Moving day", month: 1, day: 9, leadTimeDays: 14, year: 2027 },
    });
  });

  it("reads the lead time chosen for its reminder", () => {
    expect(importantDateFrom(form({ leadTimeDays: 3 }))).toEqual({
      ok: true,
      value: { kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 3 },
    });
  });

  it("reads a 29 February birthday without its year", () => {
    expect(importantDateFrom(form({ month: 2, day: "29" }))).toEqual({
      ok: true,
      value: { kind: "birthday", title: "Mom", month: 2, day: 29, leadTimeDays: 14 },
    });
  });

  it.each([
    ["no title", form({ title: "  " }), "importantDates.titleRequired"],
    ["a title past the limit", form({ title: "a".repeat(MAX_IMPORTANT_DATE_TITLE_LENGTH + 1) }), "importantDates.titleTooLong"],
    ["a title with a hidden character", form({ title: "Mom\u202E" }), "importantDates.titleInvalid"],
    ["no month", form({ month: undefined }), "importantDates.dayInvalid"],
    ["a day the month doesn't have", form({ month: 4, day: "31" }), "importantDates.dayInvalid"],
    ["a day that isn't a number", form({ day: "3rd" }), "importantDates.dayInvalid"],
    ["29 February in a common year", form({ month: 2, day: "29", year: "2027" }), "importantDates.dayInvalid"],
    ["a custom date without its year", form({ kind: "custom", year: "" }), "importantDates.yearRequired"],
    ["a year that isn't one", form({ year: "19" }), "importantDates.yearInvalid"],
    ["a four-digit year before 1900", form({ year: "1850" }), "importantDates.yearInvalid"],
    ["a year after 2200", form({ year: "2201" }), "importantDates.yearInvalid"],
  ] as const)("refuses %s", (_, input, problem) => {
    expect(importantDateFrom(input)).toEqual({ ok: false, error: problem });
  });
});

describe("inCalendarOrder", () => {
  const mom: ImportantDateView = { id: importantDateId(1), kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 };
  const wedding: ImportantDateView = {
    id: importantDateId(2),
    kind: "anniversary",
    title: "Wedding",
    month: 12,
    day: 12,
    leadTimeDays: 14,
    year: 2019,
  };
  const movedIn: ImportantDateView = {
    id: importantDateId(3),
    kind: "custom",
    title: "Moved in",
    month: 1,
    day: 9,
    leadTimeDays: 14,
    year: 2026,
  };
  const moving: ImportantDateView = { ...movedIn, id: importantDateId(4), title: "Moving day", year: 2027 };

  it("puts a date that falls today first", () => {
    const today: ImportantDateView = { ...mom, id: importantDateId(5), title: "Today", month: 11, day: 21 };

    expect(inCalendarOrder([mom, today], "2026-11-21").map(({ importantDate }) => importantDate.title)).toEqual([
      "Today",
      "Mom",
    ]);
  });

  it("keeps dates on the same day in the order they were added", () => {
    const sam: ImportantDateView = { ...mom, id: importantDateId(6), title: "Sam" };

    expect(inCalendarOrder([sam, mom], "2026-11-21").map(({ importantDate }) => importantDate.title)).toEqual([
      "Sam",
      "Mom",
    ]);
  });

  it("holds a year-less 29 February birthday on 28 February in a common year", () => {
    const leapling: ImportantDateView = { ...mom, id: importantDateId(7), title: "Leapling", month: 2, day: 29 };

    expect(inCalendarOrder([leapling], "2026-11-21")).toEqual([
      { importantDate: leapling, nextOn: "2027-02-28" },
    ]);
  });

  it("waits for an anniversary whose year is still ahead", () => {
    const planned: ImportantDateView = { ...wedding, id: importantDateId(8), title: "Planned", year: 2028 };

    expect(inCalendarOrder([planned, mom], "2026-11-21")).toEqual([
      { importantDate: mom, nextOn: "2027-03-03" },
      { importantDate: planned, nextOn: "2028-12-12" },
    ]);
  });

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
    ["important-date-not-found", { kind: "reload", problem: "importantDates.gone" }],
    ["signed-out", { kind: "check-session" }],
    ["household-not-set-up", { kind: "check-session" }],
  ] as const)("after %s decides %o", (error, decision) => {
    expect(afterImportantDateCallFailed(error)).toEqual(decision);
  });
});

describe("whenItFalls", () => {
  const t = (key: string, params?: Record<string, string | number>) =>
    `${key}${params ? JSON.stringify(params) : ""}`;

  it("says a birthday comes every year, without a year to show", () => {
    expect(
      whenItFalls({ id: importantDateId(1), kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 }, "en", t),
    ).toBe('importantDates.yearly{"kind":"importantDates.kinds.birthday","day":"March 3"}');
  });

  it("says since when an anniversary with a year comes every year", () => {
    expect(
      whenItFalls(
        { id: importantDateId(2), kind: "anniversary", title: "Wedding", month: 6, day: 12, leadTimeDays: 14, year: 2019 },
        "en",
        t,
      ),
    ).toBe('importantDates.yearlySince{"kind":"importantDates.kinds.anniversary","day":"June 12","year":2019}');
  });

  it("gives a one-off date its year", () => {
    expect(
      whenItFalls(
        { id: importantDateId(3), kind: "custom", title: "Moving day", month: 1, day: 9, leadTimeDays: 14, year: 2027 },
        "en",
        t,
      ),
    ).toBe('importantDates.once{"kind":"importantDates.kinds.custom","day":"January 9, 2027"}');
  });
});

describe("statusOf", () => {
  const t = (key: string, params?: Record<string, string | number>) =>
    `${key}${params ? JSON.stringify(params) : ""}`;
  const mom: ImportantDateView = { id: importantDateId(1), kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 7 };

  it("names the reminders of a date still to come, with its lead time", () => {
    expect(statusOf({ importantDate: mom, nextOn: "2027-03-03" }, "2027-02-24", t)).toEqual({
      kind: "reminded",
      text: 'importantDates.reminders{"leadTime":"importantDates.leadTimes.7"}',
    });
  });

  it("names only the day-of reminder once the lead-time one has passed", () => {
    expect(statusOf({ importantDate: mom, nextOn: "2027-03-03" }, "2027-02-25", t)).toEqual({
      kind: "reminded",
      text: "importantDates.remindersDayOfOnly",
    });
  });

  it("marks a date that has passed, with no reminders to name", () => {
    expect(statusOf({ importantDate: mom, nextOn: undefined }, "2027-02-24", t)).toEqual({
      kind: "passed",
      text: "importantDates.passed",
    });
  });
});

describe("goneCountsAsRemoved", () => {
  it("counts a date another Member already deleted as removed", () => {
    expect(goneCountsAsRemoved({ ok: false, error: "important-date-not-found" })).toEqual({ ok: true, value: undefined });
  });

  it("keeps any other failure", () => {
    expect(goneCountsAsRemoved({ ok: false, error: "unreachable" })).toEqual({ ok: false, error: "unreachable" });
  });
});
