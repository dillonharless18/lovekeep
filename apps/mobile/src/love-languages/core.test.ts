import { HouseholdId, MemberId, type HouseholdView, type LoveLanguages } from "@lovekeep/shared";
import { chosenBy, loveLanguagesLine, whoseChoice } from "./core";

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key);

const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");

const alexAndSam = (chosen: { readonly alex: LoveLanguages; readonly sam: LoveLanguages }): HouseholdView => ({
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: alexId, name: "Alex", loveLanguages: chosen.alex, linked: true, you: true },
    { id: samId, name: "Sam", loveLanguages: chosen.sam, linked: true, you: false },
  ],
});

describe("loveLanguagesLine", () => {
  it("says none are set yet", () => {
    expect(loveLanguagesLine([], t)).toBe("loveLanguages.notSet");
  });

  it("names the only one", () => {
    expect(loveLanguagesLine(["quality-time"], t)).toBe("loveLanguages.names.quality-time");
  });

  it("names the first, then the second", () => {
    expect(loveLanguagesLine(["physical-touch", "acts-of-service"], t)).toBe(
      'loveLanguages.firstThenSecond {"first":"loveLanguages.names.physical-touch","second":"loveLanguages.names.acts-of-service"}',
    );
  });
});

describe("chosenBy", () => {
  const household = alexAndSam({ alex: ["quality-time", "acts-of-service"], sam: ["quality-time"] });

  it("finds everyone who chose a Love language, and whether it's their first or second", () => {
    expect(chosenBy(household, "quality-time")).toEqual([
      { memberId: alexId, name: "Alex", you: true, place: "first" },
      { memberId: samId, name: "Sam", you: false, place: "first" },
    ]);
    expect(chosenBy(household, "acts-of-service")).toEqual([{ memberId: alexId, name: "Alex", you: true, place: "second" }]);
  });

  it("finds no one for a Love language nobody chose", () => {
    expect(chosenBy(household, "receiving-gifts")).toEqual([]);
  });
});

describe("whoseChoice", () => {
  it("calls yours yours, and names whose the partner's is", () => {
    expect(whoseChoice({ memberId: alexId, name: "Alex", you: true, place: "second" }, t)).toBe("loveLanguages.yours.second");
    expect(whoseChoice({ memberId: samId, name: "Sam", you: false, place: "first" }, t)).toBe('loveLanguages.partners.first {"name":"Sam"}');
  });
});
