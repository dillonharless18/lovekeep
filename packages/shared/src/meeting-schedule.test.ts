import { describe, expect, it } from "vitest";
import { MeetingRule, MeetingScheduleSetting } from "./meeting-schedule";

const everyTuesday = {
  cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
  time: "19:00",
};

describe("MeetingScheduleSetting", () => {
  it("accepts every N weeks and the Nth weekday of the month", () => {
    expect(MeetingScheduleSetting.safeParse(everyTuesday).success).toBe(true);
    expect(
      MeetingScheduleSetting.safeParse({
        ...everyTuesday,
        cadence: { kind: "monthly", week: "last", weekday: "friday" },
        startsOn: "2026-12-01",
      }).success,
    ).toBe(true);
  });

  it("carries no time zone: the Household's applies", () => {
    expect(MeetingScheduleSetting.parse({ ...everyTuesday, timeZone: "Europe/London" })).toStrictEqual(everyTuesday);
  });

  it.each([
    ["every five weeks", { ...everyTuesday, cadence: { kind: "every-n-weeks", interval: 5, weekday: "tuesday" } }],
    ["a fifth week of the month", { ...everyTuesday, cadence: { kind: "monthly", week: "fifth", weekday: "friday" } }],
    ["a time past midnight", { ...everyTuesday, time: "24:00" }],
    ["a 12-hour time", { ...everyTuesday, time: "7:00 PM" }],
    ["an impossible date", { ...everyTuesday, startsOn: "2026-02-30" }],
  ])("refuses %s", (_, setting) => {
    expect(MeetingScheduleSetting.safeParse(setting).success).toBe(false);
  });
});

describe("MeetingRule", () => {
  const fromNovember24 = { ...everyTuesday, firstOn: "2026-11-24" };

  it.each([
    ["with the last Meeting that started", { ...fromNovember24, lastStartedOn: "2026-11-17" }],
    ["without one", fromNovember24],
  ])("reads a stored rule back exactly, %s", (_, rule) => {
    expect(MeetingRule.parse(JSON.parse(JSON.stringify(rule)))).toStrictEqual(rule);
  });

  it("reads a rule stored with its own time zone, as before the zone moved to the Household, without it", () => {
    const storedWithAZone = { ...fromNovember24, timeZone: "America/New_York" };

    expect(MeetingRule.parse(storedWithAZone)).toStrictEqual(fromNovember24);
  });
});
