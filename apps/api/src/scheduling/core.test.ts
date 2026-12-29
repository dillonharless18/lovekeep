import { DAY_MS, err, HouseholdId, MemberId, ok, type MeetingRecurrence } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import type { Household } from "../households/core";
import {
  afterInvitesSent,
  cancellationAfterHouseholdGone,
  cancellationOnDeletion,
  INVITE_RECIPIENTS_PER_DAY,
  invitesFor,
  reservationFor,
  toScheduleExport,
  type InviteOutcome,
  type InvitePlan,
  type MeetingSchedule,
} from "./core";
import { recurrenceOf } from "./recurrence-for-tests";

const now = new Date("2026-11-20T17:00:00Z");

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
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
const alexHolds = { address: "alex@example.com", name: "Alex" };
const samHolds = { address: "sam@example.com", name: "Sam" };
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

const anHourLater = recurrenceOf({ ...recurrence.rule, time: "20:00", timeZone: "America/New_York" }, now);

const allSent = (plan: InvitePlan): InviteOutcome => ({
  kind: "sent",
  ...(plan.request ? { request: ok(undefined) } : {}),
  ...(plan.cancel ? { cancel: ok(undefined) } : {}),
});

const change = (input: {
  readonly household?: Household;
  readonly existing?: MeetingSchedule;
  readonly to?: MeetingRecurrence;
  readonly outcome?: (plan: InvitePlan) => InviteOutcome;
}) => {
  const household = input.household ?? alexAndSam;
  const changedTo = input.to ?? recurrence;
  const plan = invitesFor({ household, existing: input.existing, recurrence: changedTo, now });
  const outcome = (input.outcome ?? allSent)(plan);
  return {
    plan,
    outcome,
    ...afterInvitesSent({ household, existing: input.existing, recurrence: changedTo, plan, outcome }),
  };
};

describe("invitesFor", () => {
  it("invites every Member with an email to one recurring event", () => {
    expect(change({}).plan).toEqual({
      sequence: 0,
      request: {
        method: "request",
        uid: "meeting-schedule-3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f@lovekeep",
        sequence: 0,
        recurrence,
        timeZone: "America/New_York",
        to: [alexHolds, samHolds],
        language: "en",
        sentAt: now,
        next: expect.objectContaining({ date: "2026-11-24", time: "19:00" }),
      },
    });
  });

  it("updates the same event with a higher sequence each time", () => {
    const first = change({});

    const second = change({ household: withoutSamsEmail, existing: first.schedule });

    expect(second.plan).toMatchObject({ sequence: 1, request: { sequence: 1 } });
    expect(second.schedule.invite.sequence).toBe(1);
  });

  it("cancels the event for a Member whose email is gone", () => {
    const first = change({});

    const { plan } = change({ household: withoutSamsEmail, existing: first.schedule });

    expect(plan.cancel?.to).toEqual([samHolds]);
    expect(plan.request?.to).toEqual([alexHolds]);
  });

  it("cancels at the time and zone last saved, so whoever is dropped never learns the new ones", () => {
    const first = change({});

    const { plan } = change({
      household: { ...withoutSamsEmail, timeZone: "Europe/London" },
      existing: first.schedule,
      to: anHourLater,
    });

    expect(plan.cancel).toMatchObject({ to: [samHolds], recurrence, timeZone: "America/New_York", next: { time: "19:00" } });
    expect(plan.request).toMatchObject({ to: [alexHolds], recurrence: anHourLater, timeZone: "Europe/London" });
  });
});

describe("reservationFor", () => {
  const anHourAgo = { at: new Date(now.getTime() - DAY_MS / 24), recipients: INVITE_RECIPIENTS_PER_DAY - 2 };

  const requestToBoth = change({}).plan;
  const requestAndCancel = change({ household: withoutSamsEmail, existing: change({}).schedule }).plan;
  const withARobin = { ...requestAndCancel, cancel: { ...requestToBoth.request!, to: [samHolds, { address: "robin@example.com", name: "Robin" }] } };

  it(`allows up to ${INVITE_RECIPIENTS_PER_DAY} recipients, request and cancel alike, in the day before now`, () => {
    expect(reservationFor(requestAndCancel, now)?.allows([anHourAgo])).toBe(true);
    expect(reservationFor(withARobin, now)?.allows([anHourAgo])).toBe(false);
  });

  it("counts from 24 hours back, and records the send at now", () => {
    expect(reservationFor(requestToBoth, now)).toMatchObject({
      send: { at: now, recipients: 2 },
      since: new Date("2026-11-19T17:00:00Z"),
    });
  });

  it("needs no reservation when there's no one to send to", () => {
    expect(reservationFor({}, now)).toBeUndefined();
  });
});

describe("a save that changes nothing the calendars hold", () => {
  it("sends nothing, and keeps the sequence and the holders", () => {
    const first = change({});

    const again = change({ existing: first.schedule });
    const differentCase: Household = {
      ...alexAndSam,
      members: [{ ...alex, email: "Alex@Example.com" }, sam],
    };

    expect(again.plan).toEqual({ unchanged: true, sequence: 0 });
    expect(reservationFor(again.plan, now)).toBeUndefined();
    expect(again.delivery).toBe("unchanged");
    expect(again.schedule).toEqual(first.schedule);
    expect(change({ household: differentCase, existing: first.schedule }).delivery).toBe("unchanged");
  });

  it("sends again when a holder's name changes, or the request never went out", () => {
    const first = change({});
    const renamed: Household = { ...alexAndSam, members: [alex, { ...sam, name: "Samuel" }] };
    const neverSent = change({ outcome: () => ({ kind: "sent", request: err("not-sent") }) });

    expect(change({ household: renamed, existing: first.schedule }).plan.request?.sequence).toBe(1);
    expect(change({ existing: neverSent.schedule }).plan.request?.sequence).toBe(1);
  });

  it("sends again, in the Household's zone, when the invite went out in another zone", () => {
    const first = change({});
    const inLondon: Household = { ...alexAndSam, timeZone: "Europe/London" };

    const again = change({ household: inLondon, existing: first.schedule });

    expect(again.plan.request).toMatchObject({
      sequence: 1,
      timeZone: "Europe/London",
      next: { date: "2026-11-24", time: "19:00", startsAt: "2026-11-24T19:00:00.000Z" },
    });
    expect(again.schedule.invite.timeZone).toBe("Europe/London");
  });

  it("sends again when two Members share one holder's name and address in place of another holder", () => {
    const first = change({});
    const bothAlex: Household = {
      ...alexAndSam,
      members: [alex, { ...sam, name: "Alex", email: "ALEX@example.com" }],
    };

    const shared = change({ household: bothAlex, existing: first.schedule });
    const again = change({ household: bothAlex, existing: shared.schedule });

    expect(shared.plan.request?.to).toEqual([alexHolds, { address: "ALEX@example.com", name: "Alex" }]);
    expect(shared.plan.cancel?.to).toEqual([samHolds]);
    expect(shared.delivery).toBe("sent");
    expect(again.delivery).toBe("unchanged");
  });

  it.each([
    ["wasn't sent", (): InviteOutcome => ({ kind: "sent", request: err("not-sent") })],
    ["was over budget", (): InviteOutcome => ({ kind: "over-budget" })],
  ])("sends the same save again when the request before it %s", (_, outcome) => {
    const delivered = change({});
    const notDelivered = change({ existing: delivered.schedule, to: anHourLater, outcome });

    const again = change({ existing: notDelivered.schedule, to: anHourLater });

    expect(again.plan.request?.sequence).toBe(2);
    expect(again.delivery).toBe("sent");
    expect(change({ existing: again.schedule, to: anHourLater }).delivery).toBe("unchanged");
  });
});

describe("afterInvitesSent", () => {
  it("records the recipients as holding the invite once the request went out", () => {
    const { schedule, delivery } = change({});

    expect(delivery).toBe("sent");
    expect(schedule.invite.holders).toEqual([alexHolds, samHolds]);
  });

  it("keeps the zone the calendars hold until a request in the new zone goes out", () => {
    const first = change({});
    const inLondon: Household = { ...alexAndSam, timeZone: "Europe/London" };
    const failed = (outcome: InviteOutcome) =>
      change({ household: inLondon, existing: first.schedule, outcome: () => outcome }).schedule;

    expect(failed({ kind: "sent", request: err("not-sent") }).invite.timeZone).toBe("America/New_York");
    expect(failed({ kind: "over-budget" }).invite.timeZone).toBe("America/New_York");
    expect(cancellationOnDeletion(failed({ kind: "over-budget" }), inLondon, now)?.cancel.timeZone).toBe("America/New_York");
    expect(change({ household: inLondon, existing: first.schedule }).schedule.invite.timeZone).toBe("Europe/London");
  });

  it("adds no holder when the request didn't go out", () => {
    const { schedule, delivery } = change({ outcome: () => ({ kind: "sent", request: err("not-sent") }) });

    expect(delivery).toBe("not-sent");
    expect(schedule.invite.holders).toEqual([]);
  });

  it("tries a cancel once: a dropped Member stops being a holder even when it didn't go out", () => {
    const first = change({});

    const cancelFailed = change({
      household: withoutSamsEmail,
      existing: first.schedule,
      outcome: () => ({ kind: "sent", request: ok(undefined), cancel: err("not-sent") }),
    });

    expect(cancelFailed.delivery).toBe("sent");
    expect(cancelFailed.schedule.invite.holders).toEqual([alexHolds]);
    expect(change({ household: withoutSamsEmail, existing: cancelFailed.schedule }).plan.cancel).toBeUndefined();
  });

  it("saves the schedule over budget, keeping only holders who are still recipients", () => {
    const first = change({});

    const overBudget = change({
      household: withoutSamsEmail,
      existing: first.schedule,
      outcome: () => ({ kind: "over-budget" }),
    });

    expect(overBudget.delivery).toBe("over-budget");
    expect(overBudget.schedule.recurrence).toEqual(recurrence);
    expect(overBudget.schedule.invite.holders).toEqual([alexHolds]);
  });

  it("says which Members the request went to, and nobody when it didn't go out", () => {
    const first = change({});

    expect(first.sentTo).toEqual([alex.id, sam.id]);
    expect(change({ household: withoutSamsEmail, existing: first.schedule }).sentTo).toEqual([alex.id]);
    expect(change({ existing: first.schedule }).sentTo).toEqual([]);
    expect(change({ household: withoutEmails, existing: first.schedule }).sentTo).toEqual([]);
    expect(change({ outcome: () => ({ kind: "sent", request: err("not-sent") }) }).sentTo).toEqual([]);
    expect(change({ outcome: () => ({ kind: "over-budget" }) }).sentTo).toEqual([]);
  });

  it("says no-recipients when no Member has an email, even while a cancel goes out", () => {
    const first = change({});

    const { delivery, schedule } = change({ household: withoutEmails, existing: first.schedule });

    expect(delivery).toBe("no-recipients");
    expect(schedule.invite.holders).toEqual([]);
    expect(change({ household: withoutEmails }).delivery).toBe("no-recipients");
    expect(change({ household: withoutEmails, existing: schedule }).delivery).toBe("no-recipients");
  });
});

describe("cancellationOnDeletion", () => {
  it("cancels the event for everyone holding it", () => {
    const { schedule } = change({});

    expect(cancellationOnDeletion(schedule, alexAndSam, now)).toMatchObject({
      sender: alex.identity,
      cancel: { method: "cancel", sequence: 1, to: schedule.invite.holders },
    });
  });

  it("cancels in the zone the calendars hold the event in", () => {
    const { schedule } = change({});

    expect(cancellationOnDeletion(schedule, { ...alexAndSam, timeZone: "Europe/London" }, now)?.cancel.timeZone).toBe(
      "America/New_York",
    );
  });

  it("sends nothing with no one holding it, or no linked Member to count it against", () => {
    const { schedule } = change({});
    const noOneLinked: Household = { ...alexAndSam, members: [{ id: alex.id, name: alex.name }, sam] };

    expect(cancellationOnDeletion(change({ household: withoutEmails }).schedule, alexAndSam, now)).toBeUndefined();
    expect(cancellationOnDeletion(schedule, noOneLinked, now)).toBeUndefined();
  });
});

describe("cancellationAfterHouseholdGone", () => {
  it("takes back the request that went out, with a higher sequence", () => {
    const { plan, outcome } = change({});

    expect(cancellationAfterHouseholdGone(plan, outcome, now)).toMatchObject({
      method: "cancel",
      sequence: 1,
      to: [alexHolds, samHolds],
    });
  });

  it("sends nothing when no request went out", () => {
    const { plan } = change({});

    expect(cancellationAfterHouseholdGone(plan, { kind: "over-budget" }, now)).toBeUndefined();
    expect(cancellationAfterHouseholdGone(plan, { kind: "sent", request: err("not-sent") }, now)).toBeUndefined();
  });
});

describe("toScheduleExport", () => {
  it("includes the last Meeting that started when the rule carries one", () => {
    const { schedule } = change({});
    const carrying: MeetingSchedule = {
      ...schedule,
      recurrence: { ...recurrence, rule: { ...recurrence.rule, lastStartedOn: "2026-11-10" } },
    };

    expect(toScheduleExport(carrying, alexAndSam)).toMatchObject({ firstOn: "2026-11-24", lastStartedOn: "2026-11-10" });
    expect(toScheduleExport(schedule, alexAndSam)).not.toHaveProperty("lastStartedOn");
  });

  it("says whether the calendars are known to hold the schedule", () => {
    const sent = change({});
    const notSent = change({ outcome: () => ({ kind: "sent", request: err("not-sent") }) });

    expect(toScheduleExport(sent.schedule, alexAndSam)).toMatchObject({
      invite: { sequence: 0, upToDate: true, timeZone: "America/New_York" },
    });
    expect(toScheduleExport(notSent.schedule, alexAndSam)).toMatchObject({ invite: { sequence: 0, upToDate: false } });
  });

  it("never names the address of someone who has left, though it's kept until their calendar is told", () => {
    const { schedule } = change({});

    expect(schedule.invite.holders.map(({ address }) => address)).toContain("sam@example.com");
    expect(toScheduleExport(schedule, withoutSamsEmail)).toMatchObject({ invite: { sentTo: [{ address: "alex@example.com" }] } });
  });
});
