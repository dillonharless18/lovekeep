import { describe, expect, it } from "vitest";
import {
  changesEmail,
  HouseholdChanges,
  HouseholdSetup,
  HouseholdView,
  MAX_MEMBERS,
  maySetLoveLanguagesOf,
} from "./households";
import { todayFor } from "./household-today";

describe("changesEmail", () => {
  it.each([
    ["a different email", "sam@example.com", "samuel@example.com", true],
    ["removing an email", "sam@example.com", null, true],
    ["a first email", undefined, "sam@example.com", true],
    ["the same email", "sam@example.com", "sam@example.com", false],
    ["no email asked for", "sam@example.com", undefined, false],
    ["removing an email that isn't there", undefined, null, false],
  ] as const)("treats %s as a change: %s", (_, current, requested, expected) => {
    expect(changesEmail(current, requested)).toBe(expected);
  });
});

const memberIds = [
  "5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  "6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e",
  "7c3f4e5d-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
];

const member = (index: number, you = false) => ({
  id: memberIds[index],
  name: ["Alex", "Sam", "Robin"][index],
  loveLanguages: [],
  linked: you,
  you,
});

const householdOf = (members: readonly ReturnType<typeof member>[]) => ({
  id: "3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f",
  language: "en",
  timeZone: "America/New_York",
  members,
});

describe("HouseholdView", () => {
  it("holds two or more Members, in the order given", () => {
    const parsed = HouseholdView.parse(householdOf([member(0, true), member(1), member(2)]));

    expect(parsed.members.map(({ name }) => name)).toEqual(["Alex", "Sam", "Robin"]);
  });

  it(`shows a Household of more than ${MAX_MEMBERS}: the cap bounds only what a request may send`, () => {
    const many = Array.from({ length: MAX_MEMBERS + 1 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
      name: `Member ${i}`,
      loveLanguages: [],
      linked: i === 0,
      you: i === 0,
    }));

    expect(HouseholdView.safeParse(householdOf(many)).success).toBe(true);
  });

  it("refuses a Household of one", () => {
    expect(HouseholdView.safeParse(householdOf([member(0, true)])).success).toBe(false);
  });

  it.each([
    ["no Member is", [member(0), member(1), member(2)]],
    ["two Members are", [member(0, true), member(1, true), member(2)]],
  ])("refuses a Household where %s you", (_, members) => {
    expect(HouseholdView.safeParse(householdOf(members)).success).toBe(false);
  });
});

describe("HouseholdSetup", () => {
  const setup = (otherMembers: readonly { name: string; email?: string }[]) => ({
    yourName: "Alex",
    otherMembers,
    language: "en",
    timeZone: "America/New_York",
  });

  it.each([
    ["a line break", "Sam\nBCC: everyone"],
    ["a control character", "Sam\u0007"],
    ["a right-to-left override", "Sam\u202Egnp.exe"],
    ["a zero-width space", "Sa\u200Bm"],
    ["a line separator", "Sam\u2028BCC: everyone"],
    ["a paragraph separator", "Sam\u2029BCC: everyone"],
    ["nothing visible", "\u200D\u200D"],
    ["only Hangul fillers", "\u115F\u1160\u3164\uFFA0"],
    ["only a blank Braille pattern", "\u2800"],
  ])("refuses a name with %s", (_, name) => {
    expect(HouseholdSetup.safeParse(setup([{ name }])).success).toBe(false);
  });

  it("keeps names in any script, accents and emoji included", () => {
    for (const name of ["Zoë", "Søren", "José", "李明", "Sam 🌻"]) {
      expect(HouseholdSetup.safeParse(setup([{ name }])).success).toBe(true);
    }
  });

  it("takes you and one or more other Members", () => {
    expect(
      HouseholdSetup.parse(setup([{ name: "Sam", email: "sam@example.com" }, { name: "Robin" }])),
    ).toEqual(setup([{ name: "Sam", email: "sam@example.com" }, { name: "Robin" }]));
  });

  it("keeps the Household's time zone in the listed spelling", () => {
    expect(HouseholdSetup.parse({ ...setup([{ name: "Sam" }]), timeZone: "Asia/Saigon" }).timeZone).toBe(
      "Asia/Ho_Chi_Minh",
    );
  });

  it.each([
    ["no time zone", undefined],
    ["an unknown time zone", "Mars/Olympus_Mons"],
    ["an offset rather than a zone", "+05:30"],
  ])("refuses a setup with %s", (_, timeZone) => {
    expect(HouseholdSetup.safeParse({ ...setup([{ name: "Sam" }]), timeZone }).success).toBe(false);
  });

  it("refuses a setup with no other Member", () => {
    expect(HouseholdSetup.safeParse(setup([])).success).toBe(false);
  });

  it(`refuses more than ${MAX_MEMBERS} Members in all`, () => {
    const others = Array.from({ length: MAX_MEMBERS }, (_, i) => ({ name: `Member ${i}` }));

    expect(HouseholdSetup.safeParse(setup(others)).success).toBe(false);
    expect(HouseholdSetup.safeParse(setup(others.slice(1))).success).toBe(true);
  });
});

describe("HouseholdChanges", () => {
  it("changes Members by id", () => {
    const changes = { members: [{ id: memberIds[0], name: "Alexandra" }, { id: memberIds[2], email: null }] };

    expect(HouseholdChanges.parse(changes)).toEqual(changes);
  });

  it("refuses two changes to the same Member", () => {
    expect(
      HouseholdChanges.safeParse({
        members: [{ id: memberIds[0], name: "Alexandra" }, { id: memberIds[0], name: "Al" }],
      }).success,
    ).toBe(false);
  });
});

describe("todayFor", () => {
  const lateEveningInNewYork = new Date("2026-11-22T03:30:00.000Z");

  it.each([
    ["America/New_York", "2026-11-21"],
    ["Europe/London", "2026-11-22"],
    ["Pacific/Auckland", "2026-11-22"],
    ["Pacific/Honolulu", "2026-11-21"],
  ])("is the calendar date in the Household's zone, %s: %s", (timeZone, today) => {
    expect(todayFor({ timeZone }, lateEveningInNewYork)).toBe(today);
  });

  it("turns over at midnight in the Household's zone, not in UTC", () => {
    const newYork = { timeZone: "America/New_York" };

    expect(todayFor(newYork, new Date("2026-11-22T04:59:59.999Z"))).toBe("2026-11-21");
    expect(todayFor(newYork, new Date("2026-11-22T05:00:00.000Z"))).toBe("2026-11-22");
  });
});

describe("maySetLoveLanguagesOf", () => {
  it.each([
    ["your own", { linked: true, you: true }, true],
    ["an unlinked Member's, for them", { linked: false, you: false }, true],
    ["another linked Member's", { linked: true, you: false }, false],
  ])("answers for %s", (_, member, allowed) => {
    expect(maySetLoveLanguagesOf(member)).toBe(allowed);
  });
});
