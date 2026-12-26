import { ImportantDateId, MAX_IMPORTANT_DATES } from "@lovekeep/shared";
import { alexAndSam } from "../testing/households";
import { describe, expect, it } from "vitest";
import {
  addImportantDate,
  afterImportantDateRemoved,
  afterImportantDateReplaced,
  afterImportantDateStored,
  editImportantDate,
  keepsScheduling,
  importantDateReminderKeyPrefix,
  remindersFollowingZone,
  remindersToRedo,
  remindersToTopUp,
  topUpIsDue,
  importantDateReminders,
  importantDatesExport,
  removeImportantDate,
  toImportantDateList,
  type ImportantDate,
  type ImportantDateReminders,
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

const momsKey = (on: string, moment: "lead-time" | "day-of") => `important-date:${momsBirthday.id}:${on}:${moment}`;

const dueTimesOf = (reminders: ImportantDateReminders) => reminders.schedule.map(({ dueAt }) => dueAt.toISOString());

describe("importantDateReminders", () => {
  it("reminds the whole Household at 9:00 its lead time before each of the next two occurrences, and on the day", () => {
    const reminders = importantDateReminders(momsBirthday, alexAndSam, now);

    expect(reminders.schedule.map(({ key, dueAt }) => [key, dueAt.toISOString()])).toEqual([
      [momsKey("2027-03-03", "lead-time"), "2027-02-17T14:00:00.000Z"],
      [momsKey("2027-03-03", "day-of"), "2027-03-03T14:00:00.000Z"],
      [momsKey("2028-03-03", "lead-time"), "2028-02-18T14:00:00.000Z"],
      [momsKey("2028-03-03", "day-of"), "2028-03-03T14:00:00.000Z"],
    ]);
    expect(reminders.schedule.map((reminder) => reminder.for)).toEqual(Array(4).fill({ kind: "household" }));
  });

  it("replaces every reminder the date had before", () => {
    const { cancelStartingWith, schedule } = importantDateReminders(momsBirthday, alexAndSam, now);

    expect(schedule.every(({ key }) => key.startsWith(cancelStartingWith))).toBe(true);
    expect(importantDateReminders(wedding, alexAndSam, now).cancelStartingWith).not.toBe(cancelStartingWith);
  });

  it("follows the date's own lead time", () => {
    const reminders = importantDateReminders({ ...momsBirthday, leadTimeDays: 3 }, alexAndSam, now);

    expect(dueTimesOf(reminders)[0]).toBe("2027-02-28T14:00:00.000Z");
  });

  it("works the time out in the Household's time zone", () => {
    const reminders = importantDateReminders(momsBirthday, { ...alexAndSam, timeZone: "Pacific/Auckland" }, now);

    expect(dueTimesOf(reminders)[1]).toBe("2027-03-02T20:00:00.000Z");
  });

  it("leaves out a reminder whose time has already passed", () => {
    const tenDaysBefore = new Date("2027-02-21T12:00:00.000Z");

    expect(dueTimesOf(importantDateReminders(momsBirthday, alexAndSam, tenDaysBefore))).toEqual([
      "2027-03-03T14:00:00.000Z",
      "2028-02-18T14:00:00.000Z",
      "2028-03-03T14:00:00.000Z",
    ]);
  });

  it("still reminds on the day until 9:00 that morning", () => {
    const earlyThatMorning = new Date("2027-03-03T13:00:00.000Z");
    const thatAfternoon = new Date("2027-03-03T20:00:00.000Z");

    expect(dueTimesOf(importantDateReminders(momsBirthday, alexAndSam, earlyThatMorning))[0]).toBe(
      "2027-03-03T14:00:00.000Z",
    );
    expect(dueTimesOf(importantDateReminders(momsBirthday, alexAndSam, thatAfternoon))[0]).toBe(
      "2028-02-18T14:00:00.000Z",
    );
  });

  it("reminds a one-off date once, and a passed one not at all", () => {
    expect(dueTimesOf(importantDateReminders(movingDay, alexAndSam, now))).toEqual([
      "2026-12-26T14:00:00.000Z",
      "2027-01-09T14:00:00.000Z",
    ]);
    expect(importantDateReminders(movingDay, alexAndSam, new Date("2027-01-10T12:00:00.000Z")).schedule).toEqual([]);
  });

  it("reminds a 29 February birthday on 28 February in a common year", () => {
    const leapDay = { ...momsBirthday, month: 2, day: 29 };

    expect(importantDateReminders(leapDay, alexAndSam, now).schedule.map(({ key }) => key)).toEqual([
      momsKey("2027-02-28", "lead-time"),
      momsKey("2027-02-28", "day-of"),
      momsKey("2028-02-29", "lead-time"),
      momsKey("2028-02-29", "day-of"),
    ]);
  });

  it("says what the date is and when, from the catalog, with nothing but the date in it", () => {
    const [leadTime, dayOf] = importantDateReminders(momsBirthday, alexAndSam, now).schedule;

    expect(leadTime?.notification).toEqual({
      title: "Mom",
      body: "Birthday in 2 weeks, on Wednesday, March 3.",
    });
    expect(dayOf?.notification).toEqual({ title: "Mom", body: "Birthday today." });
  });

  it.each([
    [1, "Anniversary in 1 day, on Saturday, June 12."],
    [3, "Anniversary in 3 days, on Saturday, June 12."],
    [7, "Anniversary in 1 week, on Saturday, June 12."],
    [28, "Anniversary in 4 weeks, on Saturday, June 12."],
  ] as const)("words a %i-day lead time for the Household's language", (leadTimeDays, body) => {
    const [leadTime] = importantDateReminders({ ...wedding, leadTimeDays }, alexAndSam, now).schedule;

    expect(leadTime?.notification.body).toBe(body);
  });

  it("calls a custom date an important date", () => {
    const [, dayOf] = importantDateReminders(movingDay, alexAndSam, now).schedule;

    expect(dayOf?.notification).toEqual({ title: "Moving day", body: "Important date today." });
  });
});

describe("remindersToRedo", () => {
  it("cancels the reminders of a date that's gone, and replaces those of one changed since, from what is stored", () => {
    const renamed = { ...wedding, title: "Our wedding" };

    expect(remindersToRedo([momsBirthday, wedding, movingDay], [renamed, movingDay])).toEqual({
      cancelStartingWith: [importantDateReminderKeyPrefix(momsBirthday.id)],
      replaceFrom: [renamed],
    });
  });
});

describe("remindersFollowingZone", () => {
  const auckland = { ...alexAndSam, timeZone: "Pacific/Auckland" };
  const honolulu = { ...alexAndSam, timeZone: "Pacific/Honolulu" };
  const pendingIn = (household: typeof alexAndSam, at: Date) =>
    importantDateReminders(momsBirthday, household, at).schedule.map(({ key, dueAt }) => ({ key, dueAt }));
  const following = (pending: ReturnType<typeof pendingIn>, household: typeof alexAndSam, at: Date) =>
    remindersFollowingZone({ importantDates: [momsBirthday], pending, household, now: at });

  it("moves each pending reminder to 9:00 in the Household's zone", () => {
    const moved = following(pendingIn(alexAndSam, now), { ...alexAndSam, timeZone: "Europe/Berlin" }, now);

    expect(moved.map(({ key, dueAt }) => [key, dueAt.toISOString()])).toEqual([
      [momsKey("2027-03-03", "lead-time"), "2027-02-17T08:00:00.000Z"],
      [momsKey("2027-03-03", "day-of"), "2027-03-03T08:00:00.000Z"],
      [momsKey("2028-03-03", "lead-time"), "2028-02-18T08:00:00.000Z"],
      [momsKey("2028-03-03", "day-of"), "2028-03-03T08:00:00.000Z"],
    ]);
  });

  it("writes nothing when every pending reminder is already at its time", () => {
    expect(following(pendingIn(alexAndSam, now), alexAndSam, now)).toEqual([]);
  });

  it("never brings back a reminder that is no longer pending", () => {
    const [, ...stillPending] = pendingIn(alexAndSam, now);

    expect(following(stillPending, { ...alexAndSam, timeZone: "Europe/Berlin" }, now).map(({ key }) => key)).not.toContain(
      momsKey("2027-03-03", "lead-time"),
    );
  });

  it("keeps a day-of reminder not yet sent when a move west makes it the day before", () => {
    const beforeNineOnTheDayInAuckland = new Date("2027-03-02T19:00:00.000Z");

    const [dayOf] = following(pendingIn(auckland, beforeNineOnTheDayInAuckland), honolulu, beforeNineOnTheDayInAuckland);

    expect(dayOf && [dayOf.key, dayOf.dueAt.toISOString()]).toEqual([momsKey("2027-03-03", "day-of"), "2027-03-03T19:00:00.000Z"]);
  });

  it("finds a pending reminder whose day is already yesterday after a move east", () => {
    const eightInTheMorningOnTheDayInHonolulu = new Date("2027-03-03T18:00:00.000Z");

    const [dayOf] = following(pendingIn(honolulu, eightInTheMorningOnTheDayInHonolulu), auckland, eightInTheMorningOnTheDayInHonolulu);

    expect(dayOf && [dayOf.key, dayOf.dueAt.toISOString()]).toEqual([
      momsKey("2027-03-03", "day-of"),
      eightInTheMorningOnTheDayInHonolulu.toISOString(),
    ]);
  });

  it("moves each date's pending reminders, and only its own", () => {
    const pending = [...pendingIn(alexAndSam, now), ...importantDateReminders(wedding, alexAndSam, now).schedule];

    const moved = remindersFollowingZone({
      importantDates: [momsBirthday, wedding],
      pending,
      household: { ...alexAndSam, timeZone: "Europe/Berlin" },
      now,
    });

    expect(moved.map(({ key }) => key)).toEqual(pending.map(({ key }) => key));
  });

  it("makes a pending reminder due now when a move east puts its time in the past", () => {
    const eightInTheEveningBeforeInHonolulu = new Date("2027-03-03T06:00:00.000Z");

    const [dayOf] = following(pendingIn(honolulu, eightInTheEveningBeforeInHonolulu), auckland, eightInTheEveningBeforeInHonolulu);

    expect(dayOf && [dayOf.key, dayOf.dueAt.toISOString()]).toEqual([
      momsKey("2027-03-03", "day-of"),
      eightInTheEveningBeforeInHonolulu.toISOString(),
    ]);
  });
});

describe("remindersToTopUp", () => {
  const threeYearsOn = new Date("2029-11-20T09:30:00.000Z");
  const heldAsPlanned = (importantDate: ImportantDate, household: typeof alexAndSam, at: Date) =>
    importantDateReminders(importantDate, household, at).schedule;
  const toppingUp = (pending: ReturnType<typeof heldAsPlanned>, at: Date) =>
    remindersToTopUp({ importantDates: [momsBirthday, wedding], pending, household: alexAndSam, now: at });

  it("schedules the next two occurrences of a date whose reminders have run out", () => {
    const momsReminders = toppingUp([], threeYearsOn).filter(({ key }) =>
      key.startsWith(importantDateReminderKeyPrefix(momsBirthday.id)),
    );

    expect(momsReminders.map(({ key, dueAt }) => [key, dueAt.toISOString()])).toEqual([
      [momsKey("2030-03-03", "lead-time"), "2030-02-17T14:00:00.000Z"],
      [momsKey("2030-03-03", "day-of"), "2030-03-03T14:00:00.000Z"],
      [momsKey("2031-03-03", "lead-time"), "2031-02-17T14:00:00.000Z"],
      [momsKey("2031-03-03", "day-of"), "2031-03-03T14:00:00.000Z"],
    ]);
  });

  it("writes nothing while every date's next two occurrences are held as planned", () => {
    const pending = [...heldAsPlanned(momsBirthday, alexAndSam, now), ...heldAsPlanned(wedding, alexAndSam, now)];

    expect(toppingUp(pending, now)).toEqual([]);
  });

  it("adds only the occurrence that has come into reach once one has passed", () => {
    const dayAfterMomsBirthday = new Date("2027-03-04T12:00:00.000Z");
    const pending = [...heldAsPlanned(momsBirthday, alexAndSam, now), ...heldAsPlanned(wedding, alexAndSam, now)];
    const stillPending = pending.filter(({ dueAt }) => dueAt.getTime() > dayAfterMomsBirthday.getTime());

    expect(toppingUp(stillPending, dayAfterMomsBirthday).map(({ key }) => key)).toEqual([
      momsKey("2029-03-03", "lead-time"),
      momsKey("2029-03-03", "day-of"),
    ]);
  });

  it("moves a pending reminder left at another zone's 9:00 back to the Household's", () => {
    const pending = [
      ...heldAsPlanned(momsBirthday, { ...alexAndSam, timeZone: "Europe/Berlin" }, now),
      ...heldAsPlanned(wedding, alexAndSam, now),
    ];

    expect(toppingUp(pending, now).map(({ key, dueAt }) => [key, dueAt.toISOString()])).toEqual([
      [momsKey("2027-03-03", "lead-time"), "2027-02-17T14:00:00.000Z"],
      [momsKey("2027-03-03", "day-of"), "2027-03-03T14:00:00.000Z"],
      [momsKey("2028-03-03", "lead-time"), "2028-02-18T14:00:00.000Z"],
      [momsKey("2028-03-03", "day-of"), "2028-03-03T14:00:00.000Z"],
    ]);
  });

  it("makes a pending reminder left at another zone's 9:00 due now once the Household's 9:00 has passed", () => {
    const honolulu = { ...alexAndSam, timeZone: "Pacific/Honolulu" };
    const auckland = { ...alexAndSam, timeZone: "Pacific/Auckland" };
    const eightInTheEveningBeforeInHonolulu = new Date("2027-03-03T06:00:00.000Z");

    const toppedUp = remindersToTopUp({
      importantDates: [momsBirthday],
      pending: heldAsPlanned(momsBirthday, honolulu, eightInTheEveningBeforeInHonolulu),
      household: auckland,
      now: eightInTheEveningBeforeInHonolulu,
    });

    expect(toppedUp.map(({ key, dueAt }) => [key, dueAt.toISOString()])).toEqual([
      [momsKey("2027-03-03", "day-of"), eightInTheEveningBeforeInHonolulu.toISOString()],
      [momsKey("2028-03-03", "lead-time"), "2028-02-17T20:00:00.000Z"],
      [momsKey("2028-03-03", "day-of"), "2028-03-02T20:00:00.000Z"],
    ]);
  });

  it("rewords a pending reminder whose date has been renamed", () => {
    const pending = [...heldAsPlanned(momsBirthday, alexAndSam, now), ...heldAsPlanned(wedding, alexAndSam, now)];

    const reworded = remindersToTopUp({
      importantDates: [{ ...momsBirthday, title: "Mum" }, wedding],
      pending,
      household: alexAndSam,
      now,
    });

    expect(reworded.map(({ notification }) => notification.title)).toEqual(["Mum", "Mum", "Mum", "Mum"]);
  });
});

describe("topUpIsDue", () => {
  it("is due on the first sweep, then again only once a day has passed", () => {
    const aMinuteShortOfADay = new Date("2026-11-21T09:29:00.000Z");
    const aDayOn = new Date("2026-11-21T09:30:00.000Z");

    expect(topUpIsDue(undefined, now)).toBe(true);
    expect(topUpIsDue(now, aMinuteShortOfADay)).toBe(false);
    expect(topUpIsDue(now, aDayOn)).toBe(true);
  });
});

describe("keepsScheduling", () => {
  it("goes on after a saved reminder, and stops once the Household is gone", () => {
    expect(keepsScheduling({ ok: true, value: undefined })).toBe(true);
    expect(keepsScheduling({ ok: false, error: "household-gone" })).toBe(false);
    expect(keepsScheduling({ ok: false, error: "member-not-in-household" })).toBe(false);
  });
});
