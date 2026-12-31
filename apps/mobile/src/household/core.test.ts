import { HouseholdId, MemberId, type HouseholdView, type MemberView } from "@lovekeep/shared";
import {
  afterEditSaved,
  changesFrom,
  setupFrom,
  youAndPartner,
  type HouseholdFormValues,
  type YouAndPartner,
} from "./core";

const filledIn: HouseholdFormValues = {
  yourName: "Alex",
  yourEmail: "",
  partnerName: "Sam",
  partnerEmail: "sam@example.com",
  language: "en",
};

const phoneZone = "America/New_York";

const member = (name: "Alex" | "Sam" | "Robin", you: boolean): MemberView => ({
  id: MemberId.parse(
    {
      Alex: "5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
      Sam: "6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e",
      Robin: "7c3f4e5d-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
    }[name],
  ),
  name,
  loveLanguages: [],
  linked: true,
  you,
});

const householdOf = (...members: readonly MemberView[]): HouseholdView => ({
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members,
});

describe("setupFrom", () => {
  it("builds the setup request from the form, with the partner as the other Member", () => {
    expect(setupFrom(filledIn, phoneZone)).toEqual({
      ok: true,
      value: {
        yourName: "Alex",
        otherMembers: [{ name: "Sam", email: "sam@example.com" }],
        language: "en",
        timeZone: "America/New_York",
      },
    });
  });

  it("leaves the partner's email out when the field is blank", () => {
    expect(setupFrom({ ...filledIn, partnerEmail: "  " }, phoneZone)).toEqual({
      ok: true,
      value: { yourName: "Alex", otherMembers: [{ name: "Sam" }], language: "en", timeZone: "America/New_York" },
    });
  });

  it("keeps your own email, for your calendar invite", () => {
    expect(setupFrom({ ...filledIn, yourEmail: "alex@example.com" }, phoneZone)).toMatchObject({
      ok: true,
      value: { yourName: "Alex", yourEmail: "alex@example.com" },
    });
  });

  it("asks for both names when one is missing", () => {
    expect(setupFrom({ ...filledIn, partnerName: "" }, phoneZone)).toEqual({
      ok: false,
      error: "household.namesRequired",
    });
  });

  it("says when a name holds hidden characters", () => {
    expect(setupFrom({ ...filledIn, partnerName: "Sam\u202E" }, phoneZone)).toEqual({
      ok: false,
      error: "household.nameInvalid",
    });
  });

  it("says when a name is too long", () => {
    expect(setupFrom({ ...filledIn, yourName: "A".repeat(51) }, phoneZone)).toEqual({
      ok: false,
      error: "household.nameTooLong",
    });
  });

  it("says when the email doesn't look right", () => {
    expect(setupFrom({ ...filledIn, partnerEmail: "sam at example" }, phoneZone)).toEqual({
      ok: false,
      error: "household.emailInvalid",
    });
  });
});

describe("the Household's time zone at setup", () => {
  it("is the phone's zone, in Lovekeep's spelling", () => {
    expect(setupFrom(filledIn, "Asia/Saigon")).toMatchObject({ ok: true, value: { timeZone: "Asia/Ho_Chi_Minh" } });
  });

  it.each(["GMT", "Etc/UTC"])("is UTC for a phone set to UTC, which names it %s", (deviceTimeZone) => {
    expect(setupFrom(filledIn, deviceTimeZone)).toMatchObject({ ok: true, value: { timeZone: "UTC" } });
  });

  it.each(["", "+05:30", "Mars/Olympus_Mons", "SGT"])(
    "asks the person to fix the phone's time zone when it names %j",
    (deviceTimeZone) => {
      expect(setupFrom(filledIn, deviceTimeZone)).toEqual({ ok: false, error: "household.timeZoneUnknown" });
    },
  );
});

describe("changesFrom", () => {
  const alexAndSam: YouAndPartner = { you: member("Alex", true), partner: member("Sam", false) };

  it("builds the edit request from the form, naming each Member by id", () => {
    expect(changesFrom(filledIn, alexAndSam)).toEqual({
      ok: true,
      value: {
        members: [
          { id: alexAndSam.you.id, name: "Alex" },
          { id: alexAndSam.partner.id, name: "Sam", email: "sam@example.com" },
        ],
      },
    });
  });

  it("says when a name holds hidden characters", () => {
    expect(changesFrom({ ...filledIn, partnerName: "Sam\u202E" }, alexAndSam)).toEqual({
      ok: false,
      error: "household.nameInvalid",
    });
  });

  it("removes the partner's email when the field is emptied", () => {
    expect(changesFrom({ ...filledIn, partnerEmail: "" }, alexAndSam)).toEqual({
      ok: true,
      value: {
        members: [
          { id: alexAndSam.you.id, name: "Alex" },
          { id: alexAndSam.partner.id, name: "Sam", email: null },
        ],
      },
    });
  });

  it("sets your own email, and removes it when the field is emptied", () => {
    const withEmail: YouAndPartner = { ...alexAndSam, you: { ...alexAndSam.you, email: "alex@example.com" } };

    expect(changesFrom({ ...filledIn, yourEmail: "alex@example.com" }, alexAndSam)).toMatchObject({
      ok: true,
      value: { members: [{ id: alexAndSam.you.id, name: "Alex", email: "alex@example.com" }, {}] },
    });
    expect(changesFrom(filledIn, withEmail)).toMatchObject({
      ok: true,
      value: { members: [{ id: alexAndSam.you.id, name: "Alex", email: null }, {}] },
    });
  });

  it("says when a name is too long", () => {
    expect(changesFrom({ ...filledIn, partnerName: "S".repeat(51) }, alexAndSam)).toEqual({
      ok: false,
      error: "household.nameTooLong",
    });
  });

  it("says when the email doesn't look right", () => {
    expect(changesFrom({ ...filledIn, partnerEmail: "sam at example" }, alexAndSam)).toEqual({
      ok: false,
      error: "household.emailInvalid",
    });
  });
});

describe("youAndPartner", () => {
  it("finds you and your partner whatever order the Members come in", () => {
    const sam = member("Sam", true);
    const alex = member("Alex", false);

    expect(youAndPartner(householdOf(alex, sam))).toEqual({ you: sam, partner: alex });
  });

  it.each([
    ["neither Member is marked you", householdOf(member("Alex", false), member("Sam", false))],
    ["both Members are marked you", householdOf(member("Alex", true), member("Sam", true))],
    [
      "the Household has three Members",
      householdOf(member("Alex", true), member("Sam", false), member("Robin", false)),
    ],
  ])("fails loudly when %s", (_, household) => {
    expect(() => youAndPartner(household)).toThrow();
  });
});

describe("afterEditSaved", () => {
  it("leaves the edit screen when it's still the one on show", () => {
    expect(afterEditSaved({ isFocused: true })).toEqual({ kind: "leave" });
  });

  it("stays put when the Member has already gone elsewhere", () => {
    expect(afterEditSaved({ isFocused: false })).toEqual({ kind: "stay" });
  });
});
