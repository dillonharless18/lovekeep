import { HouseholdId, MemberId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { invitesFor } from "./core";
import { inviteEmail } from "./invite-email";
import { recurrenceOf } from "./recurrence-for-tests";

const now = new Date("2026-11-20T17:00:00Z");

const household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", email: "alex@example.com" },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", email: "sam@example.com" },
  ],
} as const;

const recurrence = recurrenceOf(
  {
    cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
    time: "19:00",
    timeZone: "America/New_York",
  },
  now,
);

const requestFor = () => {
  const plan = invitesFor({ household, existing: undefined, recurrence, now });
  if (!plan.request) throw new Error("no invite");
  return plan.request;
};

describe("inviteEmail", () => {
  it("greets without naming anyone and gives the next Meeting on the Household's clock", () => {
    const email = inviteEmail(requestFor());

    expect(email.subject).toBe("Your Lovekeep meetings");
    expect(email.plainText).toMatch(/^Hello,\n/);
    expect(email.plainText).not.toMatch(/Alex|Sam/);
    expect(email.plainText).toContain("The next one is Tuesday, November 24, 2026 at 7:00 PM.");
  });

  it("says the Meetings are cancelled, without naming anyone", () => {
    const email = inviteEmail({ ...requestFor(), method: "cancel" });

    expect(email.subject).toBe("Your Lovekeep meetings are cancelled");
    expect(email.plainText).toMatch(/^Hello,\n/);
    expect(email.plainText).not.toMatch(/Alex|Sam/);
  });
});
