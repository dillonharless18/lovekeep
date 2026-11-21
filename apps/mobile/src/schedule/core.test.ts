import { err, ok, type MeetingScheduleView } from "@kin/shared";
import {
  afterScheduleChanged,
  afterTimeZoneChanged,
  cadenceDescription,
  formValuesFor,
  moveFrom,
  phoneTimeZoneOffer,
  screenAfterLoading,
  settingFrom,
  type ScheduleFormValues,
} from "./core";

const everyOtherTuesday: ScheduleFormValues = {
  cadence: "every-2-weeks",
  week: "first",
  weekday: "tuesday",
  time: "19:00",
};

const schedule = (cadence: MeetingScheduleView["cadence"]): MeetingScheduleView => ({
  cadence,
  time: "19:00",
  timeZone: "America/New_York",
  firstOn: "2026-11-24",
  upcoming: [],
});

const weeklyTuesdays = schedule({ kind: "every-n-weeks", interval: 1, weekday: "tuesday" });

describe("settingFrom", () => {
  it("repeats every N weeks on the weekday, at the time, leaving the zone to the Household", () => {
    expect(settingFrom(everyOtherTuesday)).toEqual({
      ok: true,
      value: {
        cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
        time: "19:00",
      },
    });
  });

  it("repeats monthly on the chosen week's weekday", () => {
    expect(settingFrom({ ...everyOtherTuesday, cadence: "monthly", week: "last" })).toMatchObject({
      ok: true,
      value: { cadence: { kind: "monthly", week: "last", weekday: "tuesday" } },
    });
  });

  it("takes a time typed without a leading zero", () => {
    expect(settingFrom({ ...everyOtherTuesday, time: " 7:05 " })).toMatchObject({
      ok: true,
      value: { time: "07:05" },
    });
  });

  it.each(["7pm", "25:00", ""])("asks again for a time of %j", (time) => {
    expect(settingFrom({ ...everyOtherTuesday, time })).toEqual({
      ok: false,
      error: "schedule.timeInvalid",
    });
  });
});

describe("formValuesFor", () => {
  it("fills the form from the schedule being changed", () => {
    expect(formValuesFor(schedule({ kind: "monthly", week: "third", weekday: "sunday" }))).toEqual({
      cadence: "monthly",
      week: "third",
      weekday: "sunday",
      time: "19:00",
    });
    expect(formValuesFor(schedule({ kind: "every-n-weeks", interval: 3, weekday: "friday" }))).toMatchObject({
      cadence: "every-3-weeks",
      weekday: "friday",
    });
  });

  it("starts a new schedule at a weekly evening", () => {
    expect(formValuesFor(undefined)).toEqual({ cadence: "weekly", week: "first", weekday: "sunday", time: "19:00" });
  });
});

describe("cadenceDescription", () => {
  it.each([
    [{ kind: "every-n-weeks", interval: 1, weekday: "tuesday" } as const, "Every Tuesday at 7:00 PM"],
    [{ kind: "every-n-weeks", interval: 3, weekday: "tuesday" } as const, "Every 3 weeks on Tuesday at 7:00 PM"],
    [{ kind: "monthly", week: "last", weekday: "friday" } as const, "The last Friday of every month at 7:00 PM"],
  ])("describes %j in words", (cadence, words) => {
    const strings = {
      "schedule.everyWeek": "Every {{weekday}} at {{time}}",
      "schedule.everyNWeeks": "Every {{count}} weeks on {{weekday}} at {{time}}",
      "schedule.monthly": "The {{week}} {{weekday}} of every month at {{time}}",
      "schedule.ordinals.last": "last",
    } as Record<string, string>;
    const t = (key: string, params: Record<string, string | number> = {}) =>
      (strings[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name]));

    expect(cadenceDescription(schedule(cadence), "en", t)).toBe(words);
  });
});

describe("moveFrom", () => {
  it("moves to the typed date and time", () => {
    expect(moveFrom("2026-12-24", "18:30")).toEqual({
      ok: true,
      value: { kind: "move", date: "2026-12-24", time: "18:30" },
    });
  });

  it.each([
    ["24/12/2026", "18:30"],
    ["2026-12-24", "half six"],
  ])("asks again for %s at %s", (date, time) => {
    expect(moveFrom(date, time)).toEqual({ ok: false, error: "schedule.moveInvalid" });
  });
});

describe("screenAfterLoading", () => {
  it("shows the schedule, or the form when there's none yet", () => {
    expect(screenAfterLoading(ok(weeklyTuesdays))).toEqual({ kind: "loaded", schedule: weeklyTuesdays });
    expect(screenAfterLoading(err("no-meeting-schedule"))).toEqual({ kind: "loaded", schedule: undefined });
  });

  it("offers a retry when Kin can't be reached, and leaves a lost session to the session", () => {
    expect(screenAfterLoading(err("unreachable"))).toEqual({ kind: "unreachable" });
    expect(screenAfterLoading(err("signed-out"))).toBeUndefined();
    expect(screenAfterLoading(err("household-not-set-up"))).toBeUndefined();
  });
});

describe("afterScheduleChanged", () => {
  it.each([
    ["sent", "schedule.invitesSent", false],
    ["not-sent", "schedule.invitesNotSent", true],
    ["no-recipients", "schedule.noRecipients", false],
    ["over-budget", "schedule.invitesOverBudget", true],
    ["unchanged", "schedule.invitesUnchanged", false],
  ] as const)("shows the saved schedule and says the invites were %s", (invites, key, problem) => {
    expect(afterScheduleChanged(ok({ schedule: weeklyTuesdays, invites }))).toEqual({
      schedule: weeklyTuesdays,
      message: { key, problem },
    });
  });

  it.each([
    ["no-meeting-schedule", "schedule.scheduleGone"],
    ["not-an-occurrence", "schedule.notAnOccurrence"],
    ["occurrence-over", "schedule.occurrenceOver"],
    ["move-to-past", "schedule.moveToPast"],
    ["too-far-ahead", "schedule.tooFarAhead"],
    ["unreachable", "common.unreachable"],
  ] as const)("explains %s, keeping the schedule shown", (error, key) => {
    expect(afterScheduleChanged(err(error))).toEqual({ message: { key, problem: true } });
  });

  it("leaves a lost session or Household to the session", () => {
    expect(afterScheduleChanged(err("signed-out"))).toEqual({});
    expect(afterScheduleChanged(err("household-not-set-up"))).toEqual({});
  });
});

describe("phoneTimeZoneOffer", () => {
  it("offers the phone's zone, by its canonical name, when it isn't the Household's", () => {
    expect(phoneTimeZoneOffer("America/New_York", "europe/london")).toBe("Europe/London");
  });

  it.each([
    ["the Household's own zone", "America/New_York"],
    ["the Household's zone by another name", "US/Eastern"],
    ["no zone it knows", "Mars/Olympus_Mons"],
    ["an offset", "-05:00"],
  ])("offers nothing when the phone names %s", (_, deviceTimeZone) => {
    expect(phoneTimeZoneOffer("America/New_York", deviceTimeZone)).toBeUndefined();
  });
});

describe("afterTimeZoneChanged", () => {
  it("says nothing once the zone is changed, and says Kin couldn't be reached otherwise", () => {
    expect(afterTimeZoneChanged(ok(undefined))).toBeUndefined();
    expect(afterTimeZoneChanged(err("unreachable"))).toEqual({ key: "common.unreachable", problem: true });
  });
});
