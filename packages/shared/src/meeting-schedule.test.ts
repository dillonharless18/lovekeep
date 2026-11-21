import { describe, expect, it } from "vitest";
import { MeetingRule, MeetingScheduleSetting } from "./meeting-schedule";

const everyTuesday = {
  cadence: { kind: "every-n-weeks", interval: 1, weekday: "tuesday" },
  time: "19:00",
  timeZone: "America/New_York",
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

  it.each([
    ["america/new_york", "America/New_York"],
    ["Asia/Saigon", "Asia/Ho_Chi_Minh"],
    ["UTC", "UTC"],
  ])("stores the zone %s by its canonical name, %s", (timeZone, canonical) => {
    expect(MeetingScheduleSetting.parse({ ...everyTuesday, timeZone }).timeZone).toBe(canonical);
  });

  it.each([
    ["every five weeks", { ...everyTuesday, cadence: { kind: "every-n-weeks", interval: 5, weekday: "tuesday" } }],
    ["a fifth week of the month", { ...everyTuesday, cadence: { kind: "monthly", week: "fifth", weekday: "friday" } }],
    ["a time past midnight", { ...everyTuesday, time: "24:00" }],
    ["a 12-hour time", { ...everyTuesday, time: "7:00 PM" }],
    ["an unknown time zone", { ...everyTuesday, timeZone: "Mars/Olympus_Mons" }],
    ["an offset rather than a zone", { ...everyTuesday, timeZone: "+05:30" }],
    ["a fixed-offset Etc zone", { ...everyTuesday, timeZone: "Etc/GMT+5" }],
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
});
