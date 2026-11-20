import { setRecurrence } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { afterRecurrenceChanged } from "./core";
import { inviteEmail } from "./invite-email";
import { HouseholdId, MemberId } from "@kin/shared";

const now = new Date("2026-11-20T17:00:00Z");

const household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", email: "alex@example.com" },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", email: "sam@example.com" },
  ],
} as const;

const recurrence = setRecurrence({
  existing: undefined,
  setting: {
    cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
    time: "19:00",
    timeZone: "America/New_York",
  },
  now,
});

describe("inviteEmail", () => {
  it("greets the Members and gives the next Meeting on the Household's clock", () => {
    const [invite] = afterRecurrenceChanged({ household, existing: undefined, recurrence, now }).invites;
    if (!invite) throw new Error("no invite");

    const email = inviteEmail(invite);

    expect(email.subject).toBe("Your Kin meetings");
    expect(email.plainText).toContain("Hi Alex and Sam,");
    expect(email.plainText).toContain("The next one is Tuesday, November 24, 2026 at 7:00 PM.");
  });

  it("says the Meetings are cancelled", () => {
    const [invite] = afterRecurrenceChanged({ household, existing: undefined, recurrence, now }).invites;
    if (!invite) throw new Error("no invite");

    expect(inviteEmail({ ...invite, method: "cancel" }).subject).toBe("Your Kin meetings are cancelled");
  });
});
