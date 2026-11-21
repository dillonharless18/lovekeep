import { HouseholdId, MemberId } from "@kin/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { startDispatchingReminders } from "./dispatch-timer";
import { makeFakePushNotifier } from "./fake-push-notifier";
import { makeFakeRemindersRepository } from "./fake-reminders-repository";
import { makeReminders } from "./shell";

const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", identity: { provider: "apple", subject: "apple-alex" } },
    { id: samId, name: "Sam" },
  ],
};
const meetingSoon = { title: "Kin", body: "Your meeting starts in an hour." };
const dueAt = new Date("2026-11-21T17:00:00.000Z");

const setUp = async () => {
  const clock = makeFakeClock(new Date("2026-11-21T16:59:30.000Z"));
  const pushNotifier = makeFakePushNotifier();
  const reminders = makeReminders({
    remindersRepository: makeFakeRemindersRepository(),
    pushNotifier,
    idGenerator: makeFakeIdGenerator(),
    clock,
  });
  await reminders.schedule(alexAndSam, { key: "meeting-soon", for: { kind: "household" }, dueAt, notification: meetingSoon });
  return { reminders, clock, pushNotifier };
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("startDispatchingReminders", () => {
  it("dispatches the due reminders every minute", async () => {
    const { reminders, clock, pushNotifier } = await setUp();
    const stop = startDispatchingReminders(reminders);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(pushNotifier.inboxOf(samId)).toEqual([]);

    clock.set(dueAt);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    stop();
  });

  it("dispatches nothing once stopped", async () => {
    const { reminders, clock, pushNotifier } = await setUp();
    const stop = startDispatchingReminders(reminders);

    stop();
    clock.set(dueAt);
    await vi.advanceTimersByTimeAsync(120_000);

    expect(pushNotifier.inboxOf(samId)).toEqual([]);
  });

  it("carries on after a dispatch fails, logging only the error's name", async () => {
    // A spy: the log is where a failed dispatch is reported, and it stays out of the test output.
    vi.spyOn(console, "error").mockImplementation(() => {});
    let dispatches = 0;
    // A stand-in dispatch: no fake port makes the real module's dispatch throw.
    const failingOnce = {
      dispatchDue: async () => {
        dispatches += 1;
        if (dispatches === 1) throw new TypeError("connection to Postgres lost: kin-db.internal");
        return { expired: 0, deliveries: { sent: 0, "no-devices": 0, "not-sent": 0 } };
      },
    };
    const stop = startDispatchingReminders(failingOnce);

    await vi.advanceTimersByTimeAsync(120_000);

    expect(dispatches).toBe(2);
    expect(console.error).toHaveBeenCalledWith("Reminder dispatch failed: TypeError");
    stop();
  });
});
