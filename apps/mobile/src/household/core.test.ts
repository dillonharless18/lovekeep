import { HouseholdId, MemberId, type HouseholdChanges, type HouseholdView, type MemberView } from "@lovekeep/shared";
import {
  afterEditSaved,
  changesFrom,
  editsNotYetHeld,
  NO_EDITS,
  setupFrom,
  valuesShown,
  withEdit,
  youAndPartner,
  type HouseholdFormEdits,
  type HouseholdFormProblem,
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

const alexsHousehold: HouseholdFormValues = { ...filledIn, yourEmail: "alex@example.com" };

const typing = (
  typed: Partial<HouseholdFormValues>,
  held: HouseholdFormValues = alexsHousehold,
  edits: HouseholdFormEdits = NO_EDITS,
): HouseholdFormEdits =>
  (Object.keys(typed) as (keyof HouseholdFormValues)[]).reduce(
    (current, field) => withEdit(current, held, field, typed[field] ?? ""),
    edits,
  );

const alexAndSam: YouAndPartner = { you: member("Alex", true), partner: member("Sam", false) };

describe("changesFrom", () => {
  const alexsId = alexAndSam.you.id;
  const samsId = alexAndSam.partner.id;

  it.each<[string, Partial<HouseholdFormValues>, HouseholdChanges["members"]]>([
    ["your name", { yourName: "Alexandra" }, [{ id: alexsId, name: "Alexandra" }]],
    ["your email", { yourEmail: "alexandra@example.com" }, [{ id: alexsId, email: "alexandra@example.com" }]],
    ["your emptied email", { yourEmail: "" }, [{ id: alexsId, email: null }]],
    ["your partner's name", { partnerName: "Samuel" }, [{ id: samsId, name: "Samuel" }]],
    ["your partner's emptied email", { partnerEmail: " " }, [{ id: samsId, email: null }]],
    [
      "everything",
      { yourName: "Alexandra", yourEmail: "", partnerName: "Samuel", partnerEmail: "samuel@example.com" },
      [
        { id: alexsId, name: "Alexandra", email: null },
        { id: samsId, name: "Samuel", email: "samuel@example.com" },
      ],
    ],
  ])("changes only %s when that's what was edited", (_, typed, members) => {
    expect(changesFrom(typing(typed), alexAndSam)).toEqual({ ok: true, value: { members } });
  });

  it.each<[string, HouseholdFormEdits]>([
    ["nothing was typed", NO_EDITS],
    ["what was typed was put back", typing({ partnerName: "Sam" }, alexsHousehold, typing({ partnerName: "Samu" }))],
    ["only spaces were added", typing({ partnerName: "Sam " })],
  ])("changes no Member when %s", (_, edits) => {
    expect(changesFrom(edits, alexAndSam)).toEqual({ ok: true, value: { members: [] } });
  });

  it("compares with what the field held when the edit began, not with a newer Household", () => {
    const newer = { ...alexsHousehold, partnerName: "Samantha" };
    const edits = typing({ partnerName: "Sam" }, newer, typing({ partnerName: "Samu" }));

    expect(changesFrom(edits, alexAndSam)).toEqual({ ok: true, value: { members: [] } });
  });

  it.each<[string, Partial<HouseholdFormValues>, HouseholdFormProblem]>([
    ["a name is emptied", { partnerName: "" }, "household.namesRequired"],
    ["a name holds hidden characters", { partnerName: "Sam\u202E" }, "household.nameInvalid"],
    ["a name is too long", { partnerName: "S".repeat(51) }, "household.nameTooLong"],
    ["the email doesn't look right", { partnerEmail: "sam at example" }, "household.emailInvalid"],
  ])("says when %s", (_, typed, problem) => {
    expect(changesFrom(typing(typed), alexAndSam)).toEqual({ ok: false, error: problem });
  });
});

describe("what the names form shows when the Household changes", () => {
  const newer: HouseholdFormValues = { ...alexsHousehold, yourName: "Al", partnerName: "Samantha" };

  it("is the newer Household, except where something was typed", () => {
    expect(valuesShown(newer, typing({ yourName: "Alexandra" }))).toEqual({ ...newer, yourName: "Alexandra" });
  });

  it("follows the Household again in a field whose typed value the Household now holds", () => {
    const edits = typing({ yourName: "Alexandra", partnerName: "Samuel" });
    const saved = { ...alexsHousehold, yourName: "Alexandra" };

    const left = editsNotYetHeld(edits, saved);

    expect(valuesShown(newer, left)).toEqual({ ...newer, partnerName: "Samuel" });
  });

  describe("once a name typed with a trailing space is saved without it", () => {
    const saved = { ...alexsHousehold, partnerName: "Samuel" };
    const leftAfterSaving = () => editsNotYetHeld(typing({ partnerName: "Samuel " }), saved);

    it("doesn't send that name again after the partner renames themselves", () => {
      const left = editsNotYetHeld(leftAfterSaving(), newer);

      expect(changesFrom(left, alexAndSam)).toEqual({ ok: true, value: { members: [] } });
    });

    it("keeps the typed text, space included", () => {
      expect(valuesShown(saved, leftAfterSaving()).partnerName).toBe("Samuel ");
    });

    it("still sends a longer name typed on from it", () => {
      const longer = typing({ partnerName: "Samuel Lee" }, saved, leftAfterSaving());

      expect(changesFrom(editsNotYetHeld(longer, saved), alexAndSam)).toEqual({
        ok: true,
        value: { members: [{ id: alexAndSam.partner.id, name: "Samuel Lee" }] },
      });
    });

    it("has nothing left to settle on a second pass", () => {
      const left = leftAfterSaving();

      expect(left.heldBefore.partnerName).toBe("Samuel");
      expect(editsNotYetHeld(left, saved)).toBe(left);
    });
  });

  it("leaves the edits alone while the Household holds none of them", () => {
    const edits = typing({ yourName: "Alexandra" });

    expect(editsNotYetHeld(edits, newer)).toBe(edits);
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
