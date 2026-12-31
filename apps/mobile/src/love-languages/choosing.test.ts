import { HouseholdId, MemberId, type HouseholdView, type LoveLanguages, type MemberView } from "@lovekeep/shared";
import { chosenNow, memberToChooseFor, picksStillStanding, problemOncePicksDrop, secondsToPickFrom, whatOpensFor, whyNotSaved, withFirst, withSecond } from "./choosing";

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
  it("starts a choice, replaces the first while keeping the second, and changes nothing when it's already the first", () => {
    expect(withFirst([], "quality-time")).toEqual(["quality-time"]);
    expect(withFirst(["quality-time"], "physical-touch")).toEqual(["physical-touch"]);
    expect(withFirst(["quality-time", "acts-of-service"], "physical-touch")).toEqual(["physical-touch", "acts-of-service"]);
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

describe("unsaved picks", () => {
  const stored: LoveLanguages = ["quality-time", "acts-of-service"];
  const sam: MemberView = { ...unlinkedSam, loveLanguages: stored };
  const unsaved = { memberId: sam.id, over: stored, picked: ["physical-touch", "acts-of-service"] } as const;

  it("shows what's stored when there are none, and the picks when there are", () => {
    expect(chosenNow(sam, undefined)).toEqual(stored);
    expect(chosenNow(sam, unsaved)).toEqual(unsaved.picked);
    expect(chosenNow(sam, { ...unsaved, picked: [] })).toEqual([]);
  });

  it("stand while the same Member may be set and has the same choice stored", () => {
    expect(picksStillStanding({ ...sam, loveLanguages: [...stored] }, unsaved)).toBe(unsaved);
  });

  it.each<[string, MemberView]>([
    ["only the Member may choose now", { ...sam, linked: true }],
    ["they were for someone else", { ...you, loveLanguages: stored }],
    ["what's stored has been cleared, as by a leave nobody here saw", { ...sam, loveLanguages: [] }],
    ["what's stored is in another order", { ...sam, loveLanguages: ["acts-of-service", "quality-time"] }],
  ])("are dropped once %s", (_, memberNow) => {
    expect(picksStillStanding(memberNow, unsaved)).toBeUndefined();
    expect(chosenNow(memberNow, unsaved)).toEqual(memberNow.loveLanguages);
  });
});

describe("problemOncePicksDrop", () => {
  it.each(["unreachable", "rate-limited"] as const)("forgets %s, since the save it was about is gone", (problem) => {
    expect(problemOncePicksDrop(problem)).toBeUndefined();
  });

  it.each(["household-changed", "member-not-in-household", "love-languages-owned-by-member"] as const)(
    "keeps %s, which says why the picks went",
    (problem) => {
      expect(problemOncePicksDrop(problem)).toBe(problem);
    },
  );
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
    ["unreachable", linkedSam, undefined],
    ["rate-limited", linkedSam, undefined],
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
