import { HouseholdId, MemberId, type HouseholdView } from "@kin/shared";
import { changesFrom, setupFrom, youAndPartner, type HouseholdFormValues } from "./core";

const filledIn: HouseholdFormValues = {
  yourName: "Alex",
  partnerName: "Sam",
  partnerEmail: "sam@example.com",
  language: "en",
};

describe("setupFrom", () => {
  it("builds the setup request from the form", () => {
    expect(setupFrom(filledIn)).toEqual({
      ok: true,
      value: { yourName: "Alex", partnerName: "Sam", partnerEmail: "sam@example.com", language: "en" },
    });
  });

  it("leaves the partner's email out when the field is blank", () => {
    expect(setupFrom({ ...filledIn, partnerEmail: "  " })).toEqual({
      ok: true,
      value: { yourName: "Alex", partnerName: "Sam", language: "en" },
    });
  });

  it("asks for both names when one is missing", () => {
    expect(setupFrom({ ...filledIn, partnerName: "" })).toEqual({
      ok: false,
      error: "household.namesRequired",
    });
  });

  it("says when a name is too long", () => {
    expect(setupFrom({ ...filledIn, yourName: "A".repeat(51) })).toEqual({
      ok: false,
      error: "household.nameTooLong",
    });
  });

  it("says when the email doesn't look right", () => {
    expect(setupFrom({ ...filledIn, partnerEmail: "sam at example" })).toEqual({
      ok: false,
      error: "household.emailInvalid",
    });
  });
});

describe("changesFrom", () => {
  it("builds the edit request from the form", () => {
    expect(changesFrom(filledIn)).toEqual({
      ok: true,
      value: { yourName: "Alex", partnerName: "Sam", partnerEmail: "sam@example.com" },
    });
  });

  it("removes the partner's email when the field is emptied", () => {
    expect(changesFrom({ ...filledIn, partnerEmail: "" })).toEqual({
      ok: true,
      value: { yourName: "Alex", partnerName: "Sam", partnerEmail: null },
    });
  });

  it("says when a name is too long", () => {
    expect(changesFrom({ ...filledIn, partnerName: "S".repeat(51) })).toEqual({
      ok: false,
      error: "household.nameTooLong",
    });
  });
});

describe("youAndPartner", () => {
  it("finds you and your partner whatever order the Members come in", () => {
    const sam = { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", linked: true, you: true };
    const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", linked: true, you: false };
    const household: HouseholdView = {
      id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
      language: "en",
      members: [alex, sam],
    };

    expect(youAndPartner(household)).toEqual({ you: sam, partner: alex });
  });
});

describe("youAndPartner, guarding the you marker", () => {
  const member = (name: string, you: boolean) => ({
    id: MemberId.parse(name === "Alex" ? "5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d" : "6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
    name,
    linked: true,
    you,
  });
  const householdOf = (alexIsYou: boolean, samIsYou: boolean): HouseholdView => ({
    id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
    language: "en",
    members: [member("Alex", alexIsYou), member("Sam", samIsYou)],
  });

  it.each([
    ["neither Member is", false, false],
    ["both Members are", true, true],
  ])("fails loudly when %s marked you", (_, alexIsYou, samIsYou) => {
    expect(() => youAndPartner(householdOf(alexIsYou, samIsYou))).toThrow();
  });
});
