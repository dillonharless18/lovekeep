import { ImportantDateId, MAX_IMPORTANT_DATES } from "@kin/shared";
import { describe, expect, it } from "vitest";
import {
  addImportantDate,
  afterImportantDateRemoved,
  afterImportantDateReplaced,
  afterImportantDateStored,
  editImportantDate,
  importantDatesExport,
  removeImportantDate,
  toImportantDateList,
  type ImportantDate,
} from "./core";

const now = new Date("2026-11-20T09:30:00.000Z");
const earlier = new Date("2026-11-18T19:00:00.000Z");

const importantDateId = (n: number) =>
  ImportantDateId.parse(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`);

const momsBirthday: ImportantDate = {
  id: importantDateId(1),
  kind: "birthday",
  title: "Mom",
  month: 3,
  day: 3,
  leadTimeDays: 14,
  addedAt: earlier,
};

const wedding: ImportantDate = {
  id: importantDateId(2),
  kind: "anniversary",
  title: "Wedding",
  month: 6,
  day: 12,
  leadTimeDays: 14,
  year: 2019,
  addedAt: now,
};

const movingDay: ImportantDate = {
  id: importantDateId(3),
  kind: "custom",
  title: "Moving day",
  month: 1,
  day: 9,
  leadTimeDays: 14,
  year: 2027,
  addedAt: earlier,
};

const titlesOf = (dates: readonly { readonly title: string }[]) => dates.map(({ title }) => title);

describe("toImportantDateList", () => {
  it("lists the Household's dates in the order they were added", () => {
    const list = toImportantDateList([wedding, movingDay, momsBirthday]);

    expect(titlesOf(list.importantDates)).toEqual(["Mom", "Moving day", "Wedding"]);
    expect(list.importantDates[0]).toEqual({
      id: momsBirthday.id,
      kind: "birthday",
      title: "Mom",
      month: 3,
      day: 3,
      leadTimeDays: 14,
    });
  });
});

describe("addImportantDate", () => {
  it("adds the date as it was given, added now", () => {
    const added = addImportantDate({
      importantDates: [momsBirthday],
      id: importantDateId(9),
      now,
      importantDate: { kind: "custom", title: "Moving day", month: 1, day: 9, leadTimeDays: 14, year: 2027 },
    });

    expect(added).toEqual({
      ok: true,
      value: {
        importantDate: { ...movingDay, id: importantDateId(9), addedAt: now },
        householdHoldsAtMost: MAX_IMPORTANT_DATES,
      },
    });
  });

  it("adds the last date the Household's limit allows", () => {
    const allButOne = Array.from({ length: MAX_IMPORTANT_DATES - 1 }, (_, n) => ({
      ...momsBirthday,
      id: importantDateId(n + 10),
    }));

    expect(
      addImportantDate({ importantDates: allButOne, id: importantDateId(9), now, importantDate: momsBirthday }).ok,
    ).toBe(true);
  });

  it("refuses a date past the Household's limit", () => {
    const full = Array.from({ length: MAX_IMPORTANT_DATES }, (_, n) => ({
      ...momsBirthday,
      id: importantDateId(n + 10),
    }));

    expect(
      addImportantDate({ importantDates: full, id: importantDateId(9), now, importantDate: momsBirthday }),
    ).toEqual({ ok: false, error: "too-many-important-dates" });
  });
});

describe("afterImportantDateStored", () => {
  it("shows the stored date, or passes on the limit the store found", () => {
    expect(afterImportantDateStored({ ok: true, value: undefined }, wedding)).toEqual({
      ok: true,
      value: {
        id: wedding.id,
        kind: "anniversary",
        title: "Wedding",
        month: 6,
        day: 12,
        leadTimeDays: 14,
        year: 2019,
      },
    });
    expect(
      afterImportantDateStored({ ok: false, error: "too-many-important-dates" }, wedding),
    ).toEqual({ ok: false, error: "too-many-important-dates" });
  });
});

describe("editImportantDate", () => {
  it("replaces everything the Member can change, keeping when it was added", () => {
    const edited = editImportantDate([momsBirthday, wedding], wedding.id, {
      kind: "custom",
      title: "Vow renewal",
      month: 6,
      day: 14,
      leadTimeDays: 14,
      year: 2027,
    });

    expect(edited).toEqual({
      ok: true,
      value: {
        id: wedding.id,
        kind: "custom",
        title: "Vow renewal",
        month: 6,
        day: 14,
        leadTimeDays: 14,
        year: 2027,
        addedAt: now,
      },
    });
  });

  it("drops a year the replacement leaves out", () => {
    const edited = editImportantDate([wedding], wedding.id, {
      kind: "anniversary",
      title: "Wedding",
      month: 6,
      day: 12,
      leadTimeDays: 14,
    });

    expect(edited).toEqual({
      ok: true,
      value: { id: wedding.id, kind: "anniversary", title: "Wedding", month: 6, day: 12, leadTimeDays: 14, addedAt: now },
    });
  });

  it("refuses a date the Household doesn't have", () => {
    expect(editImportantDate([momsBirthday], wedding.id, momsBirthday)).toEqual({
      ok: false,
      error: "important-date-not-found",
    });
  });
});

describe("afterImportantDateReplaced", () => {
  it("shows the replaced date, or reports it gone when the store missed it", () => {
    expect(afterImportantDateReplaced("matched", momsBirthday)).toEqual({
      ok: true,
      value: { id: momsBirthday.id, kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14 },
    });
    expect(afterImportantDateReplaced("missed", momsBirthday)).toEqual({
      ok: false,
      error: "important-date-not-found",
    });
  });
});

describe("removeImportantDate", () => {
  it("removes a date the Household has, and refuses one it doesn't", () => {
    expect(removeImportantDate([momsBirthday], momsBirthday.id)).toEqual({
      ok: true,
      value: momsBirthday.id,
    });
    expect(removeImportantDate([momsBirthday], wedding.id)).toEqual({
      ok: false,
      error: "important-date-not-found",
    });
  });

  it("reports the date gone when the store missed it", () => {
    expect(afterImportantDateRemoved("matched")).toEqual({ ok: true, value: undefined });
    expect(afterImportantDateRemoved("missed")).toEqual({
      ok: false,
      error: "important-date-not-found",
    });
  });
});

describe("importantDatesExport", () => {
  it("exports every date in the order added, with when it was added", () => {
    expect(importantDatesExport([wedding, momsBirthday])).toEqual([
      { id: momsBirthday.id, kind: "birthday", title: "Mom", month: 3, day: 3, leadTimeDays: 14, addedAt: earlier.toISOString() },
      {
        id: wedding.id,
        kind: "anniversary",
        title: "Wedding",
        month: 6,
        day: 12,
        leadTimeDays: 14,
        year: 2019,
        addedAt: now.toISOString(),
      },
    ]);
  });
});
