import { ImportantDateId, MAX_IMPORTANT_DATES } from "@kin/shared";
import { alexAndSam } from "../testing/households";
import { describe, expect, it } from "vitest";
import {
  addImportantDate,
  afterImportantDateRemoved,
  afterImportantDateReplaced,
  afterImportantDateStored,
  editImportantDate,
  importantDateReminderKeys,
  importantDateReminders,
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
        previous: wedding,
        edited: {
          id: wedding.id,
          kind: "custom",
          title: "Vow renewal",
          month: 6,
          day: 14,
          leadTimeDays: 14,
          year: 2027,
          addedAt: now,
        },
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

    expect(edited.ok && edited.value.edited).toEqual({
      id: wedding.id,
      kind: "anniversary",
      title: "Wedding",
      month: 6,
      day: 12,
      leadTimeDays: 14,
      addedAt: now,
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
      value: momsBirthday,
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


describe("importantDateReminders", () => {
  const remindedTimes = (reminders: ReturnType<typeof importantDateReminders>) =>
    reminders.map(({ key, dueAt }) => [key.split(":").slice(2).join(" "), dueAt.toISOString()]);

  it("reminds the whole Household at 9:00 its lead time before each of the next two occurrences, and on the day", () => {
    const reminders = importantDateReminders(momsBirthday, alexAndSam, now);

    expect(remindedTimes(reminders)).toEqual([
      ["2027-03-03 lead-time", "2027-02-17T14:00:00.000Z"],
      ["2027-03-03 day-of", "2027-03-03T14:00:00.000Z"],
      ["2028-03-03 lead-time", "2028-02-18T14:00:00.000Z"],
      ["2028-03-03 day-of", "2028-03-03T14:00:00.000Z"],
    ]);
    expect(reminders.map((reminder) => reminder.for)).toEqual(Array(4).fill({ kind: "household" }));
  });

  it("follows the date's own lead time", () => {
    const reminders = importantDateReminders({ ...momsBirthday, leadTimeDays: 3 }, alexAndSam, now);

    expect(reminders[0]?.dueAt).toEqual(new Date("2027-02-28T14:00:00.000Z"));
  });

  it("works the time out in the Household's time zone", () => {
    const reminders = importantDateReminders(momsBirthday, { ...alexAndSam, timeZone: "Pacific/Auckland" }, now);

    expect(reminders[1]?.dueAt).toEqual(new Date("2027-03-02T20:00:00.000Z"));
  });

  it("leaves out a reminder whose time has already passed", () => {
    const tenDaysBefore = new Date("2027-02-21T12:00:00.000Z");

    expect(remindedTimes(importantDateReminders(momsBirthday, alexAndSam, tenDaysBefore)).map(([at]) => at)).toEqual([
      "2027-03-03 day-of",
      "2028-03-03 lead-time",
      "2028-03-03 day-of",
    ]);
  });

  it("still reminds on the day until 9:00 that morning", () => {
    const earlyThatMorning = new Date("2027-03-03T13:00:00.000Z");
    const thatAfternoon = new Date("2027-03-03T20:00:00.000Z");

    expect(remindedTimes(importantDateReminders(momsBirthday, alexAndSam, earlyThatMorning))[0]?.[0]).toBe(
      "2027-03-03 day-of",
    );
    expect(remindedTimes(importantDateReminders(momsBirthday, alexAndSam, thatAfternoon))[0]?.[0]).toBe(
      "2028-03-03 lead-time",
    );
  });

  it("reminds a one-off date once, and a passed one not at all", () => {
    expect(remindedTimes(importantDateReminders(movingDay, alexAndSam, now)).map(([at]) => at)).toEqual([
      "2027-01-09 lead-time",
      "2027-01-09 day-of",
    ]);
    expect(importantDateReminders(movingDay, alexAndSam, new Date("2027-01-10T12:00:00.000Z"))).toEqual([]);
  });

  it("reminds a 29 February birthday on 28 February in a common year", () => {
    const leapDay = { ...momsBirthday, month: 2, day: 29 };

    expect(remindedTimes(importantDateReminders(leapDay, alexAndSam, now)).map(([at]) => at)).toEqual([
      "2027-02-28 lead-time",
      "2027-02-28 day-of",
      "2028-02-29 lead-time",
      "2028-02-29 day-of",
    ]);
  });

  it("says what the date is and when, from the catalog, with nothing but the date in it", () => {
    const [leadTime, dayOf] = importantDateReminders(momsBirthday, alexAndSam, now);

    expect(leadTime?.notification).toEqual({
      title: "Mom",
      body: "Birthday in 2 weeks, on Wednesday, March 3.",
    });
    expect(dayOf?.notification).toEqual({ title: "Mom", body: "Birthday today." });
  });

  it.each([
    [1, "Anniversary tomorrow, on Saturday, June 12."],
    [3, "Anniversary in 3 days, on Saturday, June 12."],
    [7, "Anniversary next week, on Saturday, June 12."],
    [28, "Anniversary in 4 weeks, on Saturday, June 12."],
  ] as const)("words a %i-day lead time for the Household's language", (leadTimeDays, body) => {
    const [leadTime] = importantDateReminders({ ...wedding, leadTimeDays }, alexAndSam, now);

    expect(leadTime?.notification.body).toBe(body);
  });

  it("calls a custom date an important date", () => {
    const [, dayOf] = importantDateReminders(movingDay, alexAndSam, now);

    expect(dayOf?.notification).toEqual({ title: "Moving day", body: "Important date today." });
  });
});

describe("importantDateReminderKeys", () => {
  it("names every reminder the date has coming, passed or not, so they can be cancelled", () => {
    const tenDaysBefore = new Date("2027-02-21T12:00:00.000Z");

    expect(importantDateReminderKeys(momsBirthday, alexAndSam, tenDaysBefore)).toEqual(
      importantDateReminders(momsBirthday, alexAndSam, now).map(({ key }) => key),
    );
  });
});
