import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { PUSH_RECEIPTS_READY_AFTER_MS, REMINDER_LATENESS_LIMIT_MS, type ReminderRequest } from "./core";
import { makeFakePushNotifier } from "./fake-push-notifier";
import { makeFakeRemindersRepository } from "./fake-reminders-repository";
import { DUE_REMINDERS_PER_DISPATCH, makeReminders, REMINDERS_AT_ONCE, type Reminders } from "./shell";

const [{ id: alexId }, { id: samId }] = alexAndSam.members;

const scheduledAt = new Date("2026-11-21T12:00:00.000Z");
const meetingAt = new Date("2026-11-21T18:00:00.000Z");
const meetingSoon = { title: "Lovekeep", body: "Your meeting starts in an hour." };

const beforeTheMeeting: ReminderRequest = {
  key: "meeting-soon:2026-11-21",
  for: { kind: "household" },
  dueAt: new Date("2026-11-21T17:00:00.000Z"),
  notification: meetingSoon,
};

const setUp = () => {
  const clock = makeFakeClock(scheduledAt);
  const pushNotifier = makeFakePushNotifier({ clock });
  const remindersRepository = makeFakeRemindersRepository();
  const reminders = makeReminders({
    remindersRepository,
    pushNotifier,
    idGenerator: makeFakeIdGenerator(),
    clock,
  });
  return { reminders, clock, pushNotifier, remindersRepository };
};

const scheduleMany = async (reminders: Reminders, count: number) => {
  for (let i = 0; i < count; i++) await reminders.schedule(alexAndSam, { ...beforeTheMeeting, key: `reminder-${i}` });
};

describe("dispatchDue", () => {
  it("dispatches at most DUE_REMINDERS_PER_DISPATCH reminders at once, and the rest next time", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    await scheduleMany(reminders, DUE_REMINDERS_PER_DISPATCH + 1);

    clock.set(meetingAt);
    const first = await reminders.dispatchDue();
    const second = await reminders.dispatchDue();

    expect(first.deliveries.sent).toBe(2 * DUE_REMINDERS_PER_DISPATCH);
    expect(second.deliveries.sent).toBe(2);
    expect(pushNotifier.inboxOf(samId)).toHaveLength(DUE_REMINDERS_PER_DISPATCH + 1);
  });

  it("delivers a Household's reminder to every Member once its time comes, and only once", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    await reminders.schedule(alexAndSam, beforeTheMeeting);

    clock.set(beforeTheMeeting.dueAt);
    const report = await reminders.dispatchDue();
    await reminders.dispatchDue();

    expect(report).toEqual({ expired: 0, deliveries: { sent: 2, "no-devices": 0, "not-sent": 0 }, givenUp: [] });
    expect(pushNotifier.inboxOf(alexId)).toEqual([meetingSoon]);
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("sends a reminder meant to go once only once, until a dispatch after its time forgets it", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    const once = { ...beforeTheMeeting, sendsOnceUntil: meetingAt };
    await reminders.schedule(alexAndSam, once);
    clock.set(beforeTheMeeting.dueAt);
    await reminders.dispatchDue();

    await reminders.schedule(alexAndSam, once);
    await reminders.dispatchDue();
    expect(pushNotifier.inboxOf(alexId)).toEqual([meetingSoon]);

    clock.set(meetingAt);
    await reminders.dispatchDue();
    await reminders.schedule(alexAndSam, { ...once, dueAt: meetingAt });
    await reminders.dispatchDue();
    expect(pushNotifier.inboxOf(alexId)).toEqual([meetingSoon, meetingSoon]);
  });

  it("sends a reminder whose link can't be read without it, and gives up one whose recipients can't be read, for good", async () => {
    const { reminders, clock, pushNotifier, remindersRepository } = setUp();
    await reminders.schedule(alexAndSam, beforeTheMeeting);
    await reminders.schedule(jordanAndRiley, beforeTheMeeting);
    const [alexAndSams] = await remindersRepository.allFor(alexAndSam.id);
    const [jordansAndRileys] = await remindersRepository.allFor(jordanAndRiley.id);
    if (!alexAndSams || !jordansAndRileys) throw new Error("reminders not held");
    const opensASummary = { ...meetingSoon, opens: { kind: "summary", meetingId: firstMeetingId } } as const;
    remindersRepository.storeUnreadable({ ...alexAndSams, notification: opensASummary }, "link");
    remindersRepository.storeUnreadable(jordansAndRileys, "recipients");

    clock.set(beforeTheMeeting.dueAt);
    const report = await reminders.dispatchDue();
    const next = await reminders.dispatchDue();

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    expect(pushNotifier.inboxOf(jordanAndRiley.members[0].id)).toEqual([]);
    expect(report.givenUp).toEqual([jordansAndRileys.id]);
    expect(next.givenUp).toEqual([]);
    expect(await remindersRepository.allFor(jordanAndRiley.id)).toEqual([]);
  });

  it("sends nothing before a reminder is due, and keeps it", async () => {
    const { reminders, clock, pushNotifier, remindersRepository } = setUp();
    await reminders.schedule(alexAndSam, beforeTheMeeting);

    clock.set(new Date(beforeTheMeeting.dueAt.getTime() - 1));
    await reminders.dispatchDue();

    expect(pushNotifier.inboxOf(alexId)).toEqual([]);
    expect(await remindersRepository.allFor(alexAndSam.id)).toHaveLength(1);
  });

  it("delivers a reminder for one Member to that Member alone", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    await reminders.schedule(alexAndSam, { ...beforeTheMeeting, for: { kind: "member", memberId: samId } });

    clock.set(meetingAt);
    await reminders.dispatchDue();

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    expect(pushNotifier.inboxOf(alexId)).toEqual([]);
  });

  it("drops a reminder later than the lateness limit without sending it", async () => {
    const { reminders, clock, pushNotifier, remindersRepository } = setUp();
    await reminders.schedule(alexAndSam, beforeTheMeeting);

    clock.set(new Date(beforeTheMeeting.dueAt.getTime() + REMINDER_LATENESS_LIMIT_MS + 1));
    const report = await reminders.dispatchDue();

    expect(report.expired).toBe(1);
    expect(pushNotifier.inboxOf(alexId)).toEqual([]);
    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([]);
  });

  it("still reaches the other Members when one can't be reached", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    pushNotifier.cannotReach(alexId);
    await reminders.schedule(alexAndSam, beforeTheMeeting);

    clock.set(meetingAt);
    const report = await reminders.dispatchDue();

    expect(report.deliveries).toEqual({ sent: 1, "no-devices": 0, "not-sent": 1 });
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("checks what it sent once receipts are ready, so a Member whose app is gone has no devices next time", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    pushNotifier.uninstallsApp(alexId);
    await reminders.schedule(alexAndSam, beforeTheMeeting);
    await reminders.schedule(alexAndSam, { ...beforeTheMeeting, key: "meeting-soon:2026-11-28", dueAt: meetingAt });

    clock.set(beforeTheMeeting.dueAt);
    const first = await reminders.dispatchDue();
    clock.set(new Date(beforeTheMeeting.dueAt.getTime() + PUSH_RECEIPTS_READY_AFTER_MS - 1));
    await reminders.checkDeliveries();
    expect(await pushNotifier.send(alexId, meetingSoon)).toBe("sent");
    clock.set(new Date(beforeTheMeeting.dueAt.getTime() + PUSH_RECEIPTS_READY_AFTER_MS));
    await reminders.checkDeliveries();
    clock.set(meetingAt);
    const second = await reminders.dispatchDue();

    expect(first.deliveries).toEqual({ sent: 2, "no-devices": 0, "not-sent": 0 });
    expect(second.deliveries).toEqual({ sent: 1, "no-devices": 1, "not-sent": 0 });
    expect(pushNotifier.inboxOf(alexId)).toEqual([]);
  });

  it("counts a Member with no devices apart from those it couldn't reach", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    pushNotifier.hasNoDevices(alexId);
    pushNotifier.cannotReach(samId);
    await reminders.schedule(alexAndSam, beforeTheMeeting);

    clock.set(meetingAt);
    const report = await reminders.dispatchDue();

    expect(report.deliveries).toEqual({ sent: 0, "no-devices": 1, "not-sent": 1 });
    expect(pushNotifier.inboxOf(alexId)).toEqual([]);
  });

  it("takes the due reminders one batch at a time, as it sends them", async () => {
    const { reminders, clock, pushNotifier, remindersRepository } = setUp();
    await scheduleMany(reminders, REMINDERS_AT_ONCE + 1);
    const release = pushNotifier.holdSends();

    clock.set(meetingAt);
    const dispatching = reminders.dispatchDue();
    await new Promise((resolve) => setImmediate(resolve));
    expect(await remindersRepository.allFor(alexAndSam.id)).toHaveLength(1);

    release();
    expect((await dispatching).deliveries.sent).toBe(2 * (REMINDERS_AT_ONCE + 1));
    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([]);
  });

  it("stops between batches, leaving the reminders it hasn't taken for the next dispatch", async () => {
    const { reminders, clock, pushNotifier, remindersRepository } = setUp();
    await scheduleMany(reminders, REMINDERS_AT_ONCE + 1);
    const release = pushNotifier.holdSends();
    const stopping = new AbortController();

    clock.set(meetingAt);
    const dispatching = reminders.dispatchDue(stopping.signal);
    await new Promise((resolve) => setImmediate(resolve));
    stopping.abort();
    release();

    expect((await dispatching).deliveries.sent).toBe(2 * REMINDERS_AT_ONCE);
    expect(await remindersRepository.allFor(alexAndSam.id)).toHaveLength(1);
    await reminders.dispatchDue();
    expect(pushNotifier.inboxOf(samId)).toHaveLength(REMINDERS_AT_ONCE + 1);
  });

  it("sends or expires a reminder once when two dispatches run at the same time", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    await reminders.schedule(alexAndSam, beforeTheMeeting);
    const tooLate = new Date(meetingAt.getTime() - REMINDER_LATENESS_LIMIT_MS - 1);
    await reminders.schedule(alexAndSam, { ...beforeTheMeeting, key: "too-late", dueAt: tooLate });

    clock.set(meetingAt);
    const [one, other] = await Promise.all([reminders.dispatchDue(), reminders.dispatchDue()]);

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    expect(one.expired + other.expired).toBe(1);
  });
});

describe("schedule", () => {
  it("moves a reminder scheduled again under the same key", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    await reminders.schedule(alexAndSam, beforeTheMeeting);
    const nextDay = new Date("2026-11-22T17:00:00.000Z");
    await reminders.schedule(alexAndSam, { ...beforeTheMeeting, dueAt: nextDay });

    clock.set(beforeTheMeeting.dueAt);
    await reminders.dispatchDue();
    expect(pushNotifier.inboxOf(samId)).toEqual([]);

    clock.set(nextDay);
    await reminders.dispatchDue();
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("refuses a Member from outside the Household, and keeps nothing", async () => {
    const { reminders, remindersRepository } = setUp();
    const [jordan] = jordanAndRiley.members;

    const scheduled = await reminders.schedule(alexAndSam, {
      ...beforeTheMeeting,
      for: { kind: "member", memberId: jordan.id },
    });

    expect(scheduled).toEqual({ ok: false, error: "member-not-in-household" });
    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([]);
  });
});

describe("schedule for a Household that's gone", () => {
  it("refuses, and keeps nothing", async () => {
    const { reminders, remindersRepository } = setUp();
    remindersRepository.householdDeleted(alexAndSam.id);

    expect(await reminders.schedule(alexAndSam, beforeTheMeeting)).toEqual({ ok: false, error: "household-gone" });
    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([]);
  });
});

describe("scheduleForHousehold", () => {
  const forTheHousehold = { key: beforeTheMeeting.key, dueAt: beforeTheMeeting.dueAt, notification: meetingSoon };

  it("reaches every Member once its time comes", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    expect(await reminders.scheduleForHousehold(alexAndSam, forTheHousehold)).toEqual({ ok: true, value: undefined });

    clock.set(beforeTheMeeting.dueAt);
    await reminders.dispatchDue();

    expect(pushNotifier.inboxOf(alexId)).toEqual([meetingSoon]);
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it("refuses for a Household that's gone, and keeps nothing", async () => {
    const { reminders, remindersRepository } = setUp();
    remindersRepository.householdDeleted(alexAndSam.id);

    expect(await reminders.scheduleForHousehold(alexAndSam, forTheHousehold)).toEqual({
      ok: false,
      error: "household-gone",
    });
    expect(await remindersRepository.allFor(alexAndSam.id)).toEqual([]);
  });
});

describe("heldFor", () => {
  it("hands back the reminder held under a key until it is sent, and none for another key", async () => {
    const { reminders, clock } = setUp();
    await reminders.schedule(alexAndSam, beforeTheMeeting);

    const held = await reminders.heldFor(alexAndSam, beforeTheMeeting.key);
    const otherKey = await reminders.heldFor(alexAndSam, "another-key");
    clock.set(beforeTheMeeting.dueAt);
    await reminders.dispatchDue();

    expect(held).toEqual(expect.objectContaining({ dueAt: beforeTheMeeting.dueAt, notification: meetingSoon }));
    expect(otherKey).toBeUndefined();
    expect(await reminders.heldFor(alexAndSam, beforeTheMeeting.key)).toBeUndefined();
  });
});

describe("cancel", () => {
  it("stops a reminder from being sent", async () => {
    const { reminders, clock, pushNotifier } = setUp();
    await reminders.schedule(alexAndSam, beforeTheMeeting);

    await reminders.cancel(alexAndSam, beforeTheMeeting.key);
    clock.set(meetingAt);
    await reminders.dispatchDue();

    expect(pushNotifier.inboxOf(alexId)).toEqual([]);
    expect(pushNotifier.inboxOf(samId)).toEqual([]);
  });
});
