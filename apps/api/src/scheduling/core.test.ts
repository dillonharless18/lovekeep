import { err, HouseholdId, MemberId, ok, setRecurrence } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import { afterRecurrenceChanged, cancellationOnDeletion, deliveryOf } from "./core";

const now = new Date("2026-11-20T17:00:00Z");

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    {
      id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
      name: "Alex",
      email: "alex@example.com",
      identity: { provider: "apple", subject: "apple-alex" },
    },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", email: "sam@example.com" },
  ],
};

const recurrence = setRecurrence({
  existing: undefined,
  setting: {
    cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
    time: "19:00",
    timeZone: "America/New_York",
  },
  now,
});

describe("afterRecurrenceChanged", () => {
  it("invites every Member with an email to one recurring event", () => {
    const { schedule, invites } = afterRecurrenceChanged({
      household: alexAndSam,
      existing: undefined,
      recurrence,
      now,
    });

    expect(invites).toEqual([
      {
        method: "request",
        uid: "meeting-schedule-3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f@kin",
        sequence: 0,
        recurrence,
        to: [
          { address: "alex@example.com", name: "Alex" },
          { address: "sam@example.com", name: "Sam" },
        ],
        language: "en",
        sentAt: now,
        next: expect.objectContaining({ date: "2026-11-24", time: "19:00" }),
      },
    ]);
    expect(schedule.invite).toEqual({ sequence: 0, holders: invites[0]?.to });
  });

  it("updates the same event with a higher sequence each time", () => {
    const first = afterRecurrenceChanged({ household: alexAndSam, existing: undefined, recurrence, now });

    const second = afterRecurrenceChanged({
      household: alexAndSam,
      existing: first.schedule,
      recurrence,
      now,
    });

    expect(second.invites[0]).toMatchObject({ uid: first.invites[0]?.uid, sequence: 1 });
  });

  it("cancels the event for a Member whose email is gone, and leaves out Members without one", () => {
    const first = afterRecurrenceChanged({ household: alexAndSam, existing: undefined, recurrence, now });
    const [alex, sam] = alexAndSam.members;
    const withoutSamsEmail: Household = { ...alexAndSam, members: [alex, { id: sam.id, name: sam.name }] };

    const { invites, schedule } = afterRecurrenceChanged({
      household: withoutSamsEmail,
      existing: first.schedule,
      recurrence,
      now,
    });

    expect(invites.map(({ method, to }) => ({ method, to }))).toEqual([
      { method: "request", to: [{ address: "alex@example.com", name: "Alex" }] },
      { method: "cancel", to: [{ address: "sam@example.com", name: "Sam" }] },
    ]);
    expect(schedule.invite.holders).toEqual([{ address: "alex@example.com", name: "Alex" }]);
  });

  it("sends nothing when no Member has an email", () => {
    const [alex, sam] = alexAndSam.members;
    const noEmails: Household = {
      ...alexAndSam,
      members: [{ id: alex.id, name: alex.name }, { id: sam.id, name: sam.name }],
    };

    const { invites } = afterRecurrenceChanged({ household: noEmails, existing: undefined, recurrence, now });

    expect(invites).toEqual([]);
    expect(deliveryOf(invites, [])).toBe("no-recipients");
  });
});

describe("cancellationOnDeletion", () => {
  it("cancels the event for everyone holding it", () => {
    const { schedule } = afterRecurrenceChanged({ household: alexAndSam, existing: undefined, recurrence, now });

    expect(cancellationOnDeletion(schedule, alexAndSam, now)).toMatchObject({
      method: "cancel",
      sequence: 1,
      to: schedule.invite.holders,
    });
  });
});

describe("deliveryOf", () => {
  it("is sent only when every invite went out", () => {
    const { invites } = afterRecurrenceChanged({ household: alexAndSam, existing: undefined, recurrence, now });

    expect(deliveryOf(invites, [ok(undefined)])).toBe("sent");
    expect(deliveryOf(invites, [err("not-sent")])).toBe("not-sent");
  });
});
