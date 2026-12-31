import { HouseholdId, MemberId, type HouseholdView, type MemberView } from "@lovekeep/shared";
import { memberToChooseFor, secondsToPickFrom, whatOpensFor, whyNotSaved, withFirst, withSecond } from "./choosing";

const you: MemberView = {
  id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  name: "Alex",
  loveLanguages: [],
  linked: true,
  you: true,
};
const unlinkedSam: MemberView = {
  id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
  name: "Sam",
  loveLanguages: [],
  linked: false,
  you: false,
};
const linkedSam: MemberView = { ...unlinkedSam, linked: true };

describe("picking the first", () => {
  it("starts a choice, and replaces the first while keeping the second", () => {
    expect(withFirst([], "quality-time")).toEqual(["quality-time"]);
    expect(withFirst(["quality-time"], "physical-touch")).toEqual(["physical-touch"]);
    expect(withFirst(["quality-time", "acts-of-service"], "physical-touch")).toEqual(["physical-touch", "acts-of-service"]);
  });

  it("changes nothing when it's already the first", () => {
    expect(withFirst(["quality-time", "acts-of-service"], "quality-time")).toEqual(["quality-time", "acts-of-service"]);
  });

  it("swaps the two when it was the second, so none is chosen twice", () => {
    expect(withFirst(["quality-time", "acts-of-service"], "acts-of-service")).toEqual(["acts-of-service", "quality-time"]);
  });
});

describe("picking the second", () => {
  it("adds, replaces and removes it", () => {
    expect(withSecond(["quality-time"], "acts-of-service")).toEqual(["quality-time", "acts-of-service"]);
    expect(withSecond(["quality-time", "acts-of-service"], "physical-touch")).toEqual(["quality-time", "physical-touch"]);
    expect(withSecond(["quality-time", "acts-of-service"], undefined)).toEqual(["quality-time"]);
  });

  it("takes no second without a first, nor the first again", () => {
    expect(withSecond([], "quality-time")).toEqual([]);
    expect(withSecond(["quality-time"], "quality-time")).toEqual(["quality-time"]);
  });

  it("offers the other four, and none before there's a first", () => {
    expect(secondsToPickFrom([])).toEqual([]);
    expect(secondsToPickFrom(["quality-time"])).toEqual(["words-of-affirmation", "receiving-gifts", "acts-of-service", "physical-touch"]);
  });
});

describe("whatOpensFor", () => {
  it.each([
    ["your own", you, "choosing"],
    ["an unlinked partner's", unlinkedSam, "choosing"],
    ["a linked partner's", linkedSam, "meanings"],
  ])("opens the right screen from %s", (_, member, opens) => {
    expect(whatOpensFor(member)).toBe(opens);
  });
});

describe("memberToChooseFor", () => {
  const household: HouseholdView = {
    id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
    language: "en",
    timeZone: "America/New_York",
    members: [unlinkedSam, you],
  };

  it("is the Member asked for, and you when that's nobody here", () => {
    expect(memberToChooseFor(household, unlinkedSam.id)).toBe(unlinkedSam);
    expect(memberToChooseFor(household, "someone-else")).toBe(you);
    expect(memberToChooseFor(household, undefined)).toBe(you);
  });
});

describe("whyNotSaved", () => {
  it.each([
    ["unreachable", unlinkedSam, "common.unreachable"],
    ["rate-limited", unlinkedSam, "loveLanguages.notSaved.tooManyChanges"],
    ["member-not-in-household", you, "loveLanguages.notSaved.memberGone"],
    ["love-languages-owned-by-member", linkedSam, "loveLanguages.notSaved.theirsNow"],
    ["household-changed", linkedSam, "loveLanguages.notSaved.theirsNow"],
    ["household-changed", unlinkedSam, "loveLanguages.notSaved.householdChanged"],
    ["love-languages-owned-by-member", unlinkedSam, "loveLanguages.notSaved.householdChanged"],
  ] as const)("explains %s by who can change them now", (problem, memberNow, message) => {
    expect(whyNotSaved(problem, memberNow)).toBe(message);
  });
});
