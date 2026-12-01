import { describe, expect, it } from "vitest";
import { DAY_MS, MINUTE_MS } from "./dates";
import type { MeetingCadence, MeetingScheduleSetting, Weekday, WeekOfMonth } from "./meeting-schedule";
import type { TimeZone } from "./time-zones";
import {
  changeOccurrence,
  daysBetween,
  instantOf,
  MAX_DAYS_AHEAD,
  MAX_OCCURRENCE_CHANGES,
  nextMeeting,
  offsetMinutesAt,
  setRecurrence,
  upcomingMeetings,
  type MeetingRecurrence,
} from "./meeting-schedule-rules";

const now = new Date("2026-11-20T17:00:00Z");
const newYork = "America/New_York";

type SettingInZone = MeetingScheduleSetting & { readonly timeZone: TimeZone };

const everyOtherTuesday: SettingInZone = {
  cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
  time: "19:00",
  timeZone: newYork,
};

const set = ({ timeZone, ...setting }: SettingInZone, at = now, existing?: MeetingRecurrence) => {
  const result = setRecurrence({ existing, setting, timeZone, now: at });
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

const datesOf = (recurrence: MeetingRecurrence, at = now) =>
  upcomingMeetings(recurrence, newYork, at).map(({ date }) => date);

const changed = (
  recurrence: MeetingRecurrence,
  occurrence: string,
  change: Parameters<typeof changeOccurrence>[3],
  at = now,
) => {
  const result = changeOccurrence(recurrence, newYork, occurrence, change, at);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

describe("setRecurrence and upcomingMeetings", () => {
  it("puts Meetings every other Tuesday at 19:00 on the Household's clock", () => {
    const recurrence = set(everyOtherTuesday);

    expect(recurrence.rule.firstOn).toBe("2026-11-24");
    expect(upcomingMeetings(recurrence, newYork, now).slice(0, 3)).toEqual([
      { occurrence: "2026-11-24", date: "2026-11-24", time: "19:00", startsAt: "2026-11-25T00:00:00.000Z", status: "scheduled" },
      { occurrence: "2026-12-08", date: "2026-12-08", time: "19:00", startsAt: "2026-12-09T00:00:00.000Z", status: "scheduled" },
      { occurrence: "2026-12-22", date: "2026-12-22", time: "19:00", startsAt: "2026-12-23T00:00:00.000Z", status: "scheduled" },
    ]);
  });

  it("keeps the local time across a daylight-saving change", () => {
    const recurrence = set(
      { cadence: { kind: "every-n-weeks", interval: 1, weekday: "sunday" }, time: "10:00", timeZone: newYork },
      new Date("2027-03-01T12:00:00Z"),
    );

    const [beforeChange, afterChange] = upcomingMeetings(recurrence, newYork, new Date("2027-03-01T12:00:00Z"));
    expect(beforeChange?.startsAt).toBe("2027-03-07T15:00:00.000Z");
    expect(afterChange?.startsAt).toBe("2027-03-14T14:00:00.000Z");
  });

  it("holds the same local dates and times in whatever zone it's read in, at that zone's instants", () => {
    const recurrence = set(everyOtherTuesday);

    const [inNewYork] = upcomingMeetings(recurrence, newYork, now);
    const [inLondon] = upcomingMeetings(recurrence, "Europe/London", now);

    expect(inNewYork).toMatchObject({ date: "2026-11-24", time: "19:00", startsAt: "2026-11-25T00:00:00.000Z" });
    expect(inLondon).toMatchObject({ date: "2026-11-24", time: "19:00", startsAt: "2026-11-24T19:00:00.000Z" });
  });

  it("holds monthly Meetings on the first Sunday", () => {
    const recurrence = set({ ...everyOtherTuesday, cadence: { kind: "monthly", week: "first", weekday: "sunday" } });

    expect(datesOf(recurrence).slice(0, 3)).toEqual(["2026-12-06", "2027-01-03", "2027-02-07"]);
  });

  it("holds monthly Meetings on the last Friday", () => {
    const recurrence = set({ ...everyOtherTuesday, cadence: { kind: "monthly", week: "last", weekday: "friday" } });

    expect(datesOf(recurrence).slice(0, 3)).toEqual(["2026-11-27", "2026-12-25", "2027-01-29"]);
  });

  it("starts next week when today's time has already passed", () => {
    const recurrence = set({ ...everyOtherTuesday, cadence: { kind: "every-n-weeks", interval: 2, weekday: "friday" }, time: "09:00" });

    expect(recurrence.rule.firstOn).toBe("2026-11-27");
  });

  it("starts on the first matching day on or after the date asked for", () => {
    expect(set({ ...everyOtherTuesday, startsOn: "2026-12-01" }).rule.firstOn).toBe("2026-12-01");
    expect(set({ ...everyOtherTuesday, startsOn: "2020-01-01" }).rule.firstOn).toBe("2026-11-24");
  });

  it("keeps an every-other-week rhythm when only the time changes", () => {
    const afterFirst = new Date("2026-11-26T12:00:00Z");
    const existing = set(everyOtherTuesday);

    const replaced = set({ ...everyOtherTuesday, time: "20:00" }, afterFirst, existing);

    expect(replaced.rule.firstOn).toBe("2026-12-08");
  });

  it("keeps the every-other-week rhythm when the new time has already passed today", () => {
    const existing = set({ ...everyOtherTuesday, startsOn: "2026-11-24" });
    const halfAnHourBeforeTheMeeting = new Date("2026-12-08T23:30:00Z");

    const replaced = set({ ...everyOtherTuesday, time: "18:00" }, halfAnHourBeforeTheMeeting, existing);

    expect(replaced.rule.firstOn).toBe("2026-12-22");
  });

  it("keeps the rhythm when the weekday changes", () => {
    const existing = set(everyOtherTuesday);

    const thursdays = set(
      { ...everyOtherTuesday, cadence: { kind: "every-n-weeks", interval: 2, weekday: "thursday" } },
      new Date("2026-11-25T12:00:00Z"),
      existing,
    );

    expect(thursdays.rule.firstOn).toBe("2026-12-10");
  });

  it("starts on the next Monday when a weekly Tuesday moves to Monday midweek", () => {
    const tuesdays = set({ ...everyOtherTuesday, cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" } });

    const mondays = set(
      { ...everyOtherTuesday, cadence: { kind: "every-n-weeks", interval: 1, weekday: "monday" } },
      new Date("2026-11-25T12:00:00Z"),
      tuesdays,
    );

    expect(mondays.rule.firstOn).toBe("2026-11-30");
  });

  it("keeps every-other-week weeks, Monday to Sunday, when Tuesday moves to Monday", () => {
    const existing = set(everyOtherTuesday);

    const mondays = set(
      { ...everyOtherTuesday, cadence: { kind: "every-n-weeks", interval: 2, weekday: "monday" } },
      new Date("2026-11-25T12:00:00Z"),
      existing,
    );

    expect(mondays.rule.firstOn).toBe("2026-12-07");
  });

  it("never walks the first Meeting forward, however often the monthly rule alternates", () => {
    const firstSunday = { ...everyOtherTuesday, cadence: { kind: "monthly", week: "first", weekday: "sunday" } } as const;
    const lastFriday = { ...everyOtherTuesday, cadence: { kind: "monthly", week: "last", weekday: "friday" } } as const;
    let recurrence = set(firstSunday);

    for (let i = 0; i < 40; i++) recurrence = set(i % 2 === 0 ? lastFriday : firstSunday, now, recurrence);

    expect(recurrence.rule.firstOn).toBe("2026-12-06");
  });

  it("starts afresh, on the next matching day, when the interval changes", () => {
    const existing = set({ ...everyOtherTuesday, startsOn: "2026-11-24" });
    const halfAnHourBeforeTheMeeting = new Date("2026-12-08T23:30:00Z");

    const everyThirdWeek = set(
      { ...everyOtherTuesday, cadence: { kind: "every-n-weeks", interval: 3, weekday: "tuesday" }, time: "18:00" },
      halfAnHourBeforeTheMeeting,
      existing,
    );

    expect(everyThirdWeek.rule.firstOn).toBe("2026-12-15");
  });

  it("refuses a first Meeting more than a year ahead", () => {
    expect(setRecurrence({ existing: undefined, setting: { ...everyOtherTuesday, startsOn: "2027-11-22" }, timeZone: newYork, now })).toEqual({
      ok: false,
      error: "too-far-ahead",
    });
    expect(setRecurrence({ existing: undefined, setting: { ...everyOtherTuesday, startsOn: "9999-12-28" }, timeZone: newYork, now })).toEqual({
      ok: false,
      error: "too-far-ahead",
    });
    expect(MAX_DAYS_AHEAD).toBe(366);
  });

  it("refuses when the first matching day falls past the year, though the start asked for doesn't", () => {
    const lastDayAllowed = "2027-11-21";

    expect(setRecurrence({ existing: undefined, setting: { ...everyOtherTuesday, startsOn: lastDayAllowed }, timeZone: newYork, now })).toEqual({
      ok: false,
      error: "too-far-ahead",
    });
  });

  it("keeps the changes to Meetings the new recurrence still holds, and drops the rest", () => {
    const skipped = changed(set(everyOtherTuesday), "2026-12-08", { kind: "skip" });
    const withMove = changed(skipped, "2026-12-22", { kind: "move", date: "2026-12-23", time: "18:00" });

    const sameDays = set({ ...everyOtherTuesday, time: "20:00" }, now, withMove);
    const otherDays = set({ ...everyOtherTuesday, cadence: { kind: "every-n-weeks", interval: 1, weekday: "thursday" } }, now, withMove);

    expect(sameDays.changes).toEqual(withMove.changes);
    expect(otherDays.changes).toEqual([]);
  });

  it("still lists a Meeting that started a moment ago, but not one that's over", () => {
    const recurrence = set(everyOtherTuesday);

    expect(datesOf(recurrence, new Date("2026-11-25T00:30:00Z"))[0]).toBe("2026-11-24");
    expect(datesOf(recurrence, new Date("2026-11-25T01:00:00Z"))[0]).toBe("2026-12-08");
  });
});

describe("offsetMinutesAt", () => {
  it.each([
    ["New York in winter", newYork, "2026-12-01T12:00:00Z", -300],
    ["Kolkata, half an hour past the hour", "Asia/Kolkata", "2026-12-01T12:00:00Z", 330],
    ["UTC, which Intl names a bare GMT", "UTC", "2026-12-01T12:00:00Z", 0],
  ])("reads %s", (_, timeZone, instant, minutes) => {
    expect(offsetMinutesAt(timeZone as TimeZone, new Date(instant))).toBe(minutes);
  });
});

describe("daysBetween", () => {
  it.each([
    ["the same day", "2026-11-29", "2026-11-29", 0],
    ["across a month end", "2026-11-23", "2026-12-02", 9],
    ["across a leap day", "2028-02-28", "2028-03-01", 2],
    ["backwards", "2026-11-29", "2026-11-28", -1],
  ])("counts calendar days %s", (_, from, to, days) => {
    expect(daysBetween(from, to)).toBe(days);
  });
});

describe("instantOf", () => {
  it("moves a time that doesn't exist, in the spring-forward gap, an hour later", () => {
    expect(instantOf("2027-03-14", "02:30", newYork).toISOString()).toBe("2027-03-14T07:30:00.000Z");
  });

  it("takes the earlier of a time that happens twice, when clocks fall back", () => {
    expect(instantOf("2026-11-01", "01:30", newYork).toISOString()).toBe("2026-11-01T05:30:00.000Z");
  });

  it("works in a zone with no daylight saving and a part-hour offset", () => {
    expect(instantOf("2026-11-24", "19:00", "Asia/Kathmandu").toISOString()).toBe("2026-11-24T13:15:00.000Z");
  });
});

describe("changeOccurrence", () => {
  const recurrence = set(everyOtherTuesday);

  it("skips one Meeting, keeping it listed so it can be undone", () => {
    const skipped = changed(recurrence, "2026-12-08", { kind: "skip" });

    expect(upcomingMeetings(skipped, newYork, now)[1]).toMatchObject({ occurrence: "2026-12-08", status: "skipped" });
    expect(nextMeeting(changed(recurrence, "2026-11-24", { kind: "skip" }), newYork, now)?.date).toBe("2026-12-08");
  });

  it("moves one Meeting without changing the recurrence, keeping the list in order", () => {
    const moved = changed(recurrence, "2026-11-24", { kind: "move", date: "2026-12-10", time: "08:30" });

    expect(upcomingMeetings(moved, newYork, now).slice(0, 3)).toEqual([
      expect.objectContaining({ occurrence: "2026-12-08", status: "scheduled" }),
      { occurrence: "2026-11-24", date: "2026-12-10", time: "08:30", startsAt: "2026-12-10T13:30:00.000Z", status: "moved" },
      expect.objectContaining({ occurrence: "2026-12-22", status: "scheduled" }),
    ]);
    expect(moved.rule).toEqual(recurrence.rule);
  });

  it("puts a skipped or moved Meeting back as scheduled", () => {
    const skipped = changed(recurrence, "2026-12-08", { kind: "skip" });
    const moved = changed(recurrence, "2026-12-08", { kind: "move", date: "2026-12-09", time: "19:00" });

    expect(changed(skipped, "2026-12-08", { kind: "as-scheduled" })).toEqual(recurrence);
    expect(changed(moved, "2026-12-08", { kind: "as-scheduled" })).toEqual(recurrence);
    expect(changed(recurrence, "2026-12-08", { kind: "move", date: "2026-12-08", time: "19:00" })).toEqual(recurrence);
  });

  it("refuses a date the recurrence doesn't hold a Meeting on", () => {
    expect(changeOccurrence(recurrence, newYork, "2026-12-01", { kind: "skip" }, now)).toEqual({ ok: false, error: "not-an-occurrence" });
  });

  it("refuses to change a Meeting that's over", () => {
    const later = new Date("2026-12-01T12:00:00Z");

    expect(changeOccurrence(recurrence, newYork, "2026-11-24", { kind: "skip" }, later)).toEqual({ ok: false, error: "occurrence-over" });
  });

  it("refuses to move a Meeting into the past", () => {
    expect(
      changeOccurrence(recurrence, newYork, "2026-12-08", { kind: "move", date: "2026-11-19", time: "19:00" }, now),
    ).toEqual({ ok: false, error: "move-to-past" });
  });

  it("refuses a Meeting, or a move, more than a year ahead", () => {
    expect(changeOccurrence(recurrence, newYork, "9999-12-28", { kind: "skip" }, now)).toEqual({ ok: false, error: "too-far-ahead" });
    expect(
      changeOccurrence(recurrence, newYork, "2026-12-08", { kind: "move", date: "2027-11-22", time: "19:00" }, now),
    ).toEqual({ ok: false, error: "too-far-ahead" });
  });

  it("refuses more than a set number of changes at once", () => {
    const weekly = set({ ...everyOtherTuesday, cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" } });
    let many = weekly;
    const occurrences = upcomingMeetings(weekly, newYork, now, MAX_OCCURRENCE_CHANGES + 1).map(({ occurrence }) => occurrence);
    for (const occurrence of occurrences.slice(0, MAX_OCCURRENCE_CHANGES)) {
      many = changed(many, occurrence, { kind: "skip" });
    }

    const last = occurrences[MAX_OCCURRENCE_CHANGES] ?? "";
    expect(changeOccurrence(many, newYork, last, { kind: "skip" }, now)).toEqual({ ok: false, error: "too-many-changes" });
  });

  it("forgets changes to Meetings that are over", () => {
    const skipped = changed(recurrence, "2026-11-24", { kind: "skip" });

    const later = changed(skipped, "2026-12-22", { kind: "skip" }, new Date("2026-12-01T12:00:00Z"));

    expect(later.changes.map(({ occurrence }) => occurrence)).toEqual(["2026-12-22"]);
  });
});

describe("the first Meeting of a changed schedule", () => {
  const london = "Europe/London";
  const beforeAnyMeeting = new Date("2026-10-20T12:00:00Z");
  const weeks = (interval: number, weekday: Weekday) => ({ kind: "every-n-weeks", interval, weekday }) as const;
  const monthly = (week: WeekOfMonth, weekday: Weekday) => ({ kind: "monthly", week, weekday }) as const;
  const startingOn = (cadence: MeetingCadence, startsOn: string, at = beforeAnyMeeting) =>
    set({ cadence, time: "19:00", timeZone: london, startsOn }, at);

  const weeklyTuesday = startingOn(weeks(1, "tuesday"), "2026-11-10");
  const everyOtherTuesdayFromNov10 = startingOn(weeks(2, "tuesday"), "2026-11-10");
  const firstSunday = startingOn(monthly("first", "sunday"), "2026-11-01");
  const everyOtherTuesdayNotHeldYet = startingOn(weeks(2, "tuesday"), "2026-11-24", new Date("2026-11-20T12:00:00Z"));

  const rows = [
    [1, weeklyTuesday, weeks(1, "thursday"), "19:00", "2026-11-25T12:00", "2026-12-03"],
    [2, weeklyTuesday, weeks(1, "monday"), "19:00", "2026-11-25T12:00", "2026-11-30"],
    [3, weeklyTuesday, weeks(1, "thursday"), "19:00", "2026-11-24T12:00", "2026-11-26"],
    [4, weeklyTuesday, weeks(1, "thursday"), "19:00", "2026-11-24T20:30", "2026-12-03"],
    [5, weeklyTuesday, weeks(1, "monday"), "19:00", "2026-11-24T12:00", "2026-11-30"],
    [6, weeklyTuesday, weeks(1, "tuesday"), "21:30", "2026-11-24T12:00", "2026-11-24"],
    [7, weeklyTuesday, weeks(1, "tuesday"), "21:30", "2026-11-24T20:30", "2026-12-01"],
    [8, weeklyTuesday, weeks(1, "tuesday"), "18:00", "2026-11-24T18:30", "2026-12-01"],
    [9, everyOtherTuesdayFromNov10, weeks(2, "thursday"), "19:00", "2026-11-25T12:00", "2026-12-10"],
    [10, everyOtherTuesdayFromNov10, weeks(2, "monday"), "19:00", "2026-11-25T12:00", "2026-12-07"],
    [11, everyOtherTuesdayFromNov10, weeks(2, "thursday"), "19:00", "2026-12-02T12:00", "2026-12-10"],
    [12, everyOtherTuesdayFromNov10, weeks(2, "thursday"), "19:00", "2026-11-24T12:00", "2026-11-26"],
    [13, everyOtherTuesdayFromNov10, weeks(2, "tuesday"), "20:00", "2026-11-24T12:00", "2026-11-24"],
    [14, everyOtherTuesdayFromNov10, weeks(2, "tuesday"), "21:30", "2026-11-24T20:30", "2026-12-08"],
    [15, everyOtherTuesdayFromNov10, weeks(2, "tuesday"), "18:00", "2026-11-24T18:30", "2026-12-08"],
    [16, everyOtherTuesdayFromNov10, weeks(3, "tuesday"), "19:00", "2026-11-25T12:00", "2026-12-15"],
    [17, everyOtherTuesdayFromNov10, weeks(1, "thursday"), "19:00", "2026-11-25T12:00", "2026-12-03"],
    [18, weeklyTuesday, weeks(2, "tuesday"), "19:00", "2026-11-25T12:00", "2026-12-08"],
    [19, everyOtherTuesdayFromNov10, weeks(3, "tuesday"), "18:00", "2026-12-08T23:30", "2026-12-29"],
    [20, firstSunday, monthly("second", "sunday"), "19:00", "2026-12-07T12:00", "2027-01-10"],
    [21, firstSunday, monthly("last", "friday"), "19:00", "2026-12-07T12:00", "2027-01-29"],
    [22, firstSunday, monthly("second", "sunday"), "19:00", "2026-12-05T12:00", "2026-12-13"],
    [23, firstSunday, monthly("first", "sunday"), "21:00", "2026-12-06T12:00", "2026-12-06"],
    [24, firstSunday, monthly("first", "sunday"), "21:00", "2026-12-06T20:30", "2027-01-03"],
    [25, everyOtherTuesdayFromNov10, monthly("first", "wednesday"), "19:00", "2026-11-25T12:00", "2026-12-02"],
    [26, firstSunday, weeks(1, "tuesday"), "19:00", "2026-12-07T12:00", "2026-12-08"],
    [27, everyOtherTuesdayNotHeldYet, weeks(2, "monday"), "19:00", "2026-11-21T12:00", "2026-11-23"],
  ] as const;

  it.each(rows)("row %i comes a whole new period after the last Meeting that started", (_, existing, cadence, time, madeAt, expected) => {
    const changedSchedule = set({ cadence, time, timeZone: london }, new Date(`${madeAt}:00Z`), existing);

    expect(changedSchedule.rule.firstOn).toBe(expected);
    expect(changedSchedule.rule.time).toBe(time);
  });

  it.each(rows)("row %i keeps its rule when the same setting is saved again", (_, existing, cadence, time, madeAt) => {
    const setting = { cadence, time, timeZone: london };
    const madeOn = new Date(`${madeAt}:00Z`);
    const changedSchedule = set(setting, madeOn, existing);

    for (const later of [0, MINUTE_MS, 3 * DAY_MS]) {
      const savedAgain = set(setting, new Date(madeOn.getTime() + later), changedSchedule);

      expect(savedAgain.rule).toStrictEqual(changedSchedule.rule);
    }
  });

  const at = (cadence: MeetingCadence, time = "19:00") => ({ cadence, time, timeZone: london });
  const fiveMinutesAfter = (time: string) => `${time.slice(0, 3)}${String(Number(time.slice(3)) + 5).padStart(2, "0")}`;

  it.each(rows)("row %i lands a time change a minute later where both changes made at once would", (_, existing, cadence, time, madeAt) => {
    const madeOn = new Date(`${madeAt}:00Z`);
    const aMinuteLater = new Date(madeOn.getTime() + MINUTE_MS);
    const fiveMinutesOn = at(cadence, fiveMinutesAfter(time));

    const inTwoSteps = set(fiveMinutesOn, aMinuteLater, set(at(cadence, time), madeOn, existing));
    const atOnce = set(fiveMinutesOn, aMinuteLater, existing);

    expect(inTwoSteps.rule.firstOn).toBe(atOnce.rule.firstOn);
  });

  it("stays a whole week after the last Meeting through a second change to a weekly schedule", () => {
    const thursdays = set(at(weeks(1, "thursday")), new Date("2026-11-25T12:00:00Z"), weeklyTuesday);
    const fiveMinutesLater = new Date("2026-11-25T12:05:00Z");

    expect(thursdays.rule.firstOn).toBe("2026-12-03");
    expect(set(at(weeks(1, "thursday"), "20:00"), fiveMinutesLater, thursdays).rule.firstOn).toBe("2026-12-03");
    expect(set(at(weeks(1, "friday")), fiveMinutesLater, thursdays).rule.firstOn).toBe("2026-12-04");
    expect(set(at(weeks(1, "tuesday")), fiveMinutesLater, thursdays).rule.firstOn).toBe("2026-12-01");
  });

  it("stays two weeks after the last Meeting through a second change to an every-other-week schedule", () => {
    const thursdays = set(at(weeks(2, "thursday")), new Date("2026-11-25T12:00:00Z"), everyOtherTuesdayFromNov10);

    const mondays = set(at(weeks(2, "monday")), new Date("2026-11-25T12:05:00Z"), thursdays);

    expect(thursdays.rule.firstOn).toBe("2026-12-10");
    expect(mondays.rule.firstOn).toBe("2026-12-07");
  });

  it("stays in a later month than the last Meeting through a second change to a monthly schedule", () => {
    const secondSunday = set(at(monthly("second", "sunday")), new Date("2026-12-07T12:00:00Z"), firstSunday);

    const lastFriday = set(at(monthly("last", "friday")), new Date("2026-12-07T12:05:00Z"), secondSunday);

    expect(secondSunday.rule.firstOn).toBe("2027-01-10");
    expect(lastFriday.rule.firstOn).toBe("2027-01-29");
  });

  it("stays a week after a Meeting that started today through a second change of time", () => {
    const at2130 = set(at(weeks(1, "tuesday"), "21:30"), new Date("2026-11-24T20:30:00Z"), weeklyTuesday);

    const at2145 = set(at(weeks(1, "tuesday"), "21:45"), new Date("2026-11-24T20:35:00Z"), at2130);

    expect(at2130.rule.firstOn).toBe("2026-12-01");
    expect(at2145.rule.firstOn).toBe("2026-12-01");
  });

  it("goes by the changed schedule's own Meeting once it has had one", () => {
    const thursdays = set(at(weeks(1, "thursday")), new Date("2026-11-25T12:00:00Z"), weeklyTuesday);
    const theDayAfterItsFirstMeeting = new Date("2026-12-04T12:00:00Z");

    const mondays = set(at(weeks(1, "monday")), theDayAfterItsFirstMeeting, thursdays);

    expect(mondays.rule.firstOn).toBe("2026-12-07");
  });

  it("keeps the last Meeting that started on the rule, a start date asked for or not, and no key without one", () => {
    const theDayAfterAMeeting = new Date("2026-11-25T12:00:00Z");

    const thursdays = set(at(weeks(1, "thursday")), theDayAfterAMeeting, weeklyTuesday);
    const thursdaysFromTomorrow = set({ ...at(weeks(1, "thursday")), startsOn: "2026-11-26" }, theDayAfterAMeeting, weeklyTuesday);
    const neverHeld = set(at(weeks(2, "monday")), new Date("2026-11-21T12:00:00Z"), everyOtherTuesdayNotHeldYet);

    expect(thursdays.rule.lastStartedOn).toBe("2026-11-24");
    expect(thursdaysFromTomorrow.rule).toMatchObject({ firstOn: "2026-11-26", lastStartedOn: "2026-11-24" });
    expect(neverHeld.rule).not.toHaveProperty("lastStartedOn");
    expect(weeklyTuesday.rule).not.toHaveProperty("lastStartedOn");
  });

  it("keeps the first Meeting when a schedule that has had Meetings is saved again unchanged", () => {
    const theDayAfterAMeeting = new Date("2026-11-25T12:00:00Z");

    const savedAgain = set({ cadence: weeks(1, "tuesday"), time: "19:00", timeZone: london }, theDayAfterAMeeting, weeklyTuesday);

    expect(savedAgain.rule.firstOn).toBe("2026-11-10");
  });

  it("keeps a first Meeting that was asked for when the schedule is saved again without one", () => {
    const fromDecember8 = startingOn(weeks(2, "tuesday"), "2026-12-08", new Date("2026-11-20T12:00:00Z"));

    const savedAgain = set({ cadence: weeks(2, "tuesday"), time: "19:00", timeZone: london }, new Date("2026-11-21T12:00:00Z"), fromDecember8);

    expect(savedAgain.rule.firstOn).toBe("2026-12-08");
  });
});
