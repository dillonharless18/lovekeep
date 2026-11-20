import type { MeetingScheduleView } from "@kin/shared";
import {
  cadenceDescription,
  formValuesFor,
  inviteNotice,
  moveFrom,
  occurrenceProblem,
  settingFrom,
  type ScheduleFormValues,
} from "./core";

const everyOtherTuesday: ScheduleFormValues = {
  repeat: "2",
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

describe("settingFrom", () => {
  it("repeats every N weeks on the weekday, at the time, in the given time zone", () => {
    expect(settingFrom(everyOtherTuesday, "America/New_York")).toEqual({
      ok: true,
      value: {
        cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
        time: "19:00",
        timeZone: "America/New_York",
      },
    });
  });

  it("repeats monthly on the chosen week's weekday", () => {
    expect(settingFrom({ ...everyOtherTuesday, repeat: "monthly", week: "last" }, "Europe/London")).toMatchObject({
      ok: true,
      value: { cadence: { kind: "monthly", week: "last", weekday: "tuesday" } },
    });
  });

  it("takes a time typed without a leading zero", () => {
    expect(settingFrom({ ...everyOtherTuesday, time: " 7:05 " }, "Europe/London")).toMatchObject({
      ok: true,
      value: { time: "07:05" },
    });
  });

  it.each(["7pm", "25:00", ""])("asks again for a time of %j", (time) => {
    expect(settingFrom({ ...everyOtherTuesday, time }, "Europe/London")).toEqual({
      ok: false,
      error: "schedule.timeInvalid",
    });
  });
});

describe("formValuesFor", () => {
  it("fills the form from the schedule being changed", () => {
    expect(formValuesFor(schedule({ kind: "monthly", week: "third", weekday: "sunday" }))).toEqual({
      repeat: "monthly",
      week: "third",
      weekday: "sunday",
      time: "19:00",
    });
  });

  it("starts a new schedule at a weekly evening", () => {
    expect(formValuesFor(undefined)).toEqual({ repeat: "1", week: "first", weekday: "sunday", time: "19:00" });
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

describe("inviteNotice and occurrenceProblem", () => {
  it("says whether the calendar invites went out", () => {
    expect(inviteNotice("sent")).toBe("schedule.invitesSent");
    expect(inviteNotice("not-sent")).toBe("schedule.invitesNotSent");
    expect(inviteNotice("no-recipients")).toBe("schedule.noRecipients");
  });

  it("explains why one meeting couldn't change", () => {
    expect(occurrenceProblem("occurrence-over")).toBe("schedule.occurrenceOver");
    expect(occurrenceProblem("move-to-past")).toBe("schedule.moveToPast");
    expect(occurrenceProblem("unreachable")).toBe("common.unreachable");
  });
});
