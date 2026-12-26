import { HouseholdId, MeetingId, MemberId, PhoneId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Consent, Meeting } from "./core";
import { heldOn, heldOnViewFor, type MeetingPhone } from "./held-on";

const alex = { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex" };
const sam = { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam" };
const alexsPhone: MeetingPhone = { memberId: alex.id, phoneId: PhoneId.parse("a1000000-0000-4000-8000-000000000001") };
const alexsTablet: MeetingPhone = { memberId: alex.id, phoneId: PhoneId.parse("a2000000-0000-4000-8000-000000000002") };
const alexsOlderApp: MeetingPhone = { memberId: alex.id };
const samsPhone: MeetingPhone = { memberId: sam.id, phoneId: PhoneId.parse("b1000000-0000-4000-8000-000000000003") };
const samOnAlexsPhone: MeetingPhone = { ...alexsPhone, memberId: sam.id };

const now = new Date("2026-11-20T17:05:00Z");
const consentBy = (recordingMemberId: MemberId): Consent => ({ givenAt: now, recordingMemberId, members: [alex, sam] });
const unknownStarter: Meeting = {
  id: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  householdId: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  status: "in-progress",
  startedAt: now,
};
const startedOnAlexsPhone: Meeting = { ...unknownStarter, startedOn: alexsPhone };

describe("heldOn", () => {
  it.each([
    { phone: "the phone that started it", asking: alexsPhone, expected: "this-phone" },
    { phone: "the same Member's other phone", asking: alexsTablet, expected: "your-other-phone" },
    { phone: "the partner's phone", asking: samsPhone, expected: "partners-phone" },
    { phone: "the partner signed in on the phone that started it", asking: samOnAlexsPhone, expected: "partners-phone" },
    { phone: "the same Member's older app, which sends no id", asking: alexsOlderApp, expected: "this-phone" },
  ])("tells $phone where the Meeting is", ({ asking, expected }) => {
    expect(heldOn(startedOnAlexsPhone, asking)).toBe(expected);
    expect(heldOn({ ...startedOnAlexsPhone, consent: consentBy(alex.id) }, asking)).toBe(expected);
  });

  it("goes by Member alone for a Meeting an older app started", () => {
    const meeting: Meeting = { ...unknownStarter, startedOn: alexsOlderApp };

    expect([alexsPhone, alexsTablet, samsPhone].map((phone) => heldOn(meeting, phone))).toEqual(["this-phone", "this-phone", "partners-phone"]);
  });

  it("goes by the Recording Member for a Meeting with no stored starter, and by nobody before Consent", () => {
    expect(heldOn(unknownStarter, alexsPhone)).toBeUndefined();
    const consented = { ...unknownStarter, consent: consentBy(sam.id) };
    expect([alexsPhone, samsPhone].map((phone) => heldOn(consented, phone))).toEqual(["partners-phone", "this-phone"]);
  });

  it("leaves the Meeting with the Recording Member when an older API let the starter's partner consent", () => {
    const meeting = { ...startedOnAlexsPhone, consent: consentBy(sam.id) };

    expect([alexsPhone, samsPhone].map((phone) => heldOn(meeting, phone))).toEqual(["partners-phone", "this-phone"]);
  });
});

describe("heldOnViewFor", () => {
  it("names the partner whose phone it is, and never gives the phone's id", () => {
    expect(heldOnViewFor(startedOnAlexsPhone, samsPhone, [alex, sam])).toEqual({ heldOn: { kind: "partners-phone", name: "Alex" } });
    expect(heldOnViewFor(startedOnAlexsPhone, alexsTablet, [alex, sam])).toEqual({ heldOn: { kind: "your-other-phone" } });
  });

  it("says nothing once the Meeting is over, or when nobody knows", () => {
    expect(heldOnViewFor({ ...startedOnAlexsPhone, status: "ended" }, samsPhone, [alex, sam])).toEqual({});
    expect(heldOnViewFor(unknownStarter, samsPhone, [alex, sam])).toEqual({});
  });
});
