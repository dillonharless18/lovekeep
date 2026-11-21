import { err, HouseholdId, MemberId, ok } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import {
  afterInvitesSent,
  cancellationOnDeletion,
  INVITE_RECIPIENTS_PER_DAY,
  invitesFor,
  type InvitePlan,
  type MeetingSchedule,
  type SendResults,
} from "./core";
import { recurrenceOf } from "./recurrence-for-tests";

const now = new Date("2026-11-20T17:00:00Z");
const anHourLater = new Date("2026-11-20T18:00:00Z");
const aDayLater = new Date("2026-11-21T17:00:00Z");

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

const [alex, sam] = alexAndSam.members;
const withoutSamsEmail: Household = { ...alexAndSam, members: [alex, { id: sam.id, name: sam.name }] };
const withoutEmails: Household = {
  ...alexAndSam,
  members: [{ id: alex.id, name: alex.name }, { id: sam.id, name: sam.name }],
};

const recurrence = recurrenceOf(
  {
    cadence: { kind: "every-n-weeks", interval: 2, weekday: "tuesday" },
    time: "19:00",
    timeZone: "America/New_York",
  },
  now,
);

const allSent = (plan: InvitePlan): SendResults =>
  plan.kind === "send"
    ? {
        ...(plan.invites.request ? { request: ok(undefined) } : {}),
        ...(plan.invites.cancel ? { cancel: ok(undefined) } : {}),
      }
    : {};

const change = (input: {
  readonly household?: Household;
  readonly existing?: MeetingSchedule;
  readonly at?: Date;
  readonly send?: (plan: InvitePlan) => SendResults;
}) => {
  const household = input.household ?? alexAndSam;
  const at = input.at ?? now;
  const plan = invitesFor({ household, existing: input.existing, recurrence, now: at });
  const sent = (input.send ?? allSent)(plan);
  return { plan, ...afterInvitesSent({ household, existing: input.existing, recurrence, plan, sent, now: at }) };
};

describe("invitesFor", () => {
  it("invites every Member with an email to one recurring event", () => {
    const { plan } = change({});

    expect(plan).toEqual({
      kind: "send",
      invites: {
        request: {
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
      },
    });
  });

  it("updates the same event with a higher sequence each time", () => {
    const first = change({});

    const second = change({ existing: first.schedule });

    expect(second.plan.kind === "send" && second.plan.invites.request).toMatchObject({ sequence: 1 });
  });

  it("cancels the event for a Member whose email is gone", () => {
    const first = change({});

    const { plan } = change({ household: withoutSamsEmail, existing: first.schedule });

    expect(plan.kind === "send" && plan.invites.cancel?.to).toEqual([{ address: "sam@example.com", name: "Sam" }]);
    expect(plan.kind === "send" && plan.invites.request?.to).toEqual([{ address: "alex@example.com", name: "Alex" }]);
  });

  it(`sends to at most ${INVITE_RECIPIENTS_PER_DAY} recipients a day per Household`, () => {
    let schedule = change({}).schedule;
    for (let sent = 2; sent < INVITE_RECIPIENTS_PER_DAY; sent += 2) {
      schedule = change({ existing: schedule, at: anHourLater }).schedule;
    }

    const overBudget = change({ existing: schedule, at: anHourLater });
    const tomorrow = change({ existing: schedule, at: aDayLater });

    expect(overBudget.plan).toEqual({ kind: "over-budget" });
    expect(overBudget.delivery).toBe("over-budget");
    expect(overBudget.schedule.recurrence).toEqual(recurrence);
    expect(tomorrow.delivery).toBe("sent");
  });
});

describe("afterInvitesSent", () => {
  it("records the recipients as holding the invite once the request went out", () => {
    const { schedule, delivery } = change({});

    expect(delivery).toBe("sent");
    expect(schedule.invite.holders).toEqual([
      { address: "alex@example.com", name: "Alex" },
      { address: "sam@example.com", name: "Sam" },
    ]);
  });

  it("adds no holder when the request didn't go out", () => {
    const { schedule, delivery } = change({ send: () => ({ request: err("not-sent") }) });

    expect(delivery).toBe("not-sent");
    expect(schedule.invite.holders).toEqual([]);
  });

  it("keeps a dropped Member as a holder until their cancel goes out, so the next change cancels again", () => {
    const first = change({});
    const cancelFailed = change({
      household: withoutSamsEmail,
      existing: first.schedule,
      send: () => ({ request: ok(undefined), cancel: err("not-sent") }),
    });

    const retried = change({ household: withoutSamsEmail, existing: cancelFailed.schedule });

    expect(cancelFailed.schedule.invite.holders).toContainEqual({ address: "sam@example.com", name: "Sam" });
    expect(retried.plan.kind === "send" && retried.plan.invites.cancel?.to).toEqual([
      { address: "sam@example.com", name: "Sam" },
    ]);
    expect(retried.schedule.invite.holders).toEqual([{ address: "alex@example.com", name: "Alex" }]);
  });

  it("says sent when the request went out, whatever became of a cancel", () => {
    const first = change({});

    const { delivery } = change({
      household: withoutSamsEmail,
      existing: first.schedule,
      send: () => ({ request: ok(undefined), cancel: err("not-sent") }),
    });

    expect(delivery).toBe("sent");
  });

  it("says no-recipients when no Member has an email, even while a cancel goes out", () => {
    const first = change({});

    const { delivery } = change({ household: withoutEmails, existing: first.schedule });

    expect(delivery).toBe("no-recipients");
    expect(change({ household: withoutEmails }).delivery).toBe("no-recipients");
  });
});

describe("cancellationOnDeletion", () => {
  it("cancels the event for everyone holding it", () => {
    const { schedule } = change({});

    expect(cancellationOnDeletion(schedule, alexAndSam, now)).toMatchObject({
      method: "cancel",
      sequence: 1,
      to: schedule.invite.holders,
    });
  });
});
