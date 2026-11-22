import { describe, expect, it } from "vitest";
import { TIME_ZONE_ALIASES, TIME_ZONE_NAMES } from "./time-zone-names";
import { TimeZone } from "./time-zones";

const formatsIn = (timeZone: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return true;
  } catch {
    return false;
  }
};

describe("TimeZone", () => {
  it.each([
    "America/Argentina/Buenos_Aires",
    "Asia/Ho_Chi_Minh",
    "America/Indiana/Indianapolis",
    "America/Kentucky/Louisville",
    "UTC",
  ])("keeps %s as it is", (timeZone) => {
    expect(TimeZone.parse(timeZone)).toBe(timeZone);
  });

  it.each([
    ["Asia/Saigon", "Asia/Ho_Chi_Minh"],
    ["America/Buenos_Aires", "America/Argentina/Buenos_Aires"],
    ["America/Indianapolis", "America/Indiana/Indianapolis"],
    ["America/Louisville", "America/Kentucky/Louisville"],
    ["Asia/Kolkata", "Asia/Calcutta"],
    ["asia/ho_chi_minh", "Asia/Ho_Chi_Minh"],
    ["america/new_york", "America/New_York"],
    ["Europe/Kyiv", "Europe/Kiev"],
    ["Asia/Kathmandu", "Asia/Katmandu"],
    ["America/Nuuk", "America/Godthab"],
    ["America/Montreal", "America/Toronto"],
    ["GMT", "UTC"],
    ["Etc/UTC", "UTC"],
  ])("reads %s as the listed spelling, %s", (timeZone, spelling) => {
    expect(TimeZone.parse(timeZone)).toBe(spelling);
  });

  it.each([
    ["an abbreviation only Apple knows", "SGT"],
    ["an abbreviation, not a zone", "PST"],
    ["an old-style link", "US/Eastern"],
    ["an offset rather than a zone", "+05:30"],
    ["a fixed-offset Etc zone", "Etc/GMT+5"],
    ["an unknown zone", "Mars/Olympus_Mons"],
    ["nothing", ""],
  ])("refuses %s, %j", (_, timeZone) => {
    expect(TimeZone.safeParse(timeZone).success).toBe(false);
  });

  it("lists only zones Node's Intl formats in, aliases' targets included", () => {
    const zones = [...TIME_ZONE_NAMES, ...Object.values(TIME_ZONE_ALIASES)];

    expect(zones.filter((zone) => !formatsIn(zone))).toEqual([]);
  });

  it("lists one name for each zone Node tells apart", () => {
    const zones = new Set(
      TIME_ZONE_NAMES.map((name) => new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone),
    );

    expect(zones.size).toBe(TIME_ZONE_NAMES.length);
  });

  it("reads every zone Node lists as itself, apart from the spellings Apple lacks", () => {
    expect(Intl.supportedValuesOf("timeZone").filter((zone) => TimeZone.parse(zone) !== zone)).toEqual([
      "Africa/Asmera",
      "America/Buenos_Aires",
      "America/Catamarca",
      "America/Coral_Harbour",
      "America/Cordoba",
      "America/Indianapolis",
      "America/Jujuy",
      "America/Louisville",
      "America/Mendoza",
      "Asia/Saigon",
      "Atlantic/Faeroe",
    ]);
  });

  it("leads each alias to a listed name", () => {
    const listed = new Set(TIME_ZONE_NAMES);

    expect(Object.values(TIME_ZONE_ALIASES).filter((target) => !listed.has(target))).toEqual([]);
    expect(Object.keys(TIME_ZONE_ALIASES).filter((alias) => listed.has(alias))).toEqual([]);
  });

  it("reads every zone Node's Intl lists", () => {
    const unread = Intl.supportedValuesOf("timeZone").filter((zone) => !TimeZone.safeParse(zone).success);

    expect(unread).toEqual([]);
  });
});
