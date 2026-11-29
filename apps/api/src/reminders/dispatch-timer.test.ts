import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { alexAndSam } from "../testing/households";
import { DISPATCH_INTERVAL_MS, startDispatchingReminders } from "./dispatch-timer";
import { makeFakePushNotifier } from "./fake-push-notifier";
import { PUSH_RECEIPTS_READY_AFTER_MS } from "./core";
import { makeFakeRemindersRepository } from "./fake-reminders-repository";
import { makeReminders, REMINDERS_AT_ONCE } from "./shell";

const [{ id: alexId }, { id: samId }] = alexAndSam.members;
const meetingSoon = { title: "Kin", body: "Your meeting starts in an hour." };
const dueAt = new Date("2026-11-21T17:00:00.000Z");

const setUp = async (clockAt = new Date("2026-11-21T16:59:30.000Z")) => {
  const clock = makeFakeClock(clockAt);
  const pushNotifier = makeFakePushNotifier({ clock });
  const remindersRepository = makeFakeRemindersRepository();
  const reminders = makeReminders({ remindersRepository, pushNotifier, idGenerator: makeFakeIdGenerator(), clock });
  await reminders.schedule(alexAndSam, { key: "meeting-soon", for: { kind: "household" }, dueAt, notification: meetingSoon });
  return { reminders, clock, pushNotifier, remindersRepository };
};

const gate = () => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
};

// Spies: the log is where the timer reports each dispatch, and it stays out of the test output.
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("startDispatchingReminders", () => {
  it("dispatches the due reminders every interval, and logs only the report's counts", async () => {
    const { reminders, clock, pushNotifier } = await setUp();
    const stop = startDispatchingReminders(reminders);

    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);
    expect(pushNotifier.inboxOf(samId)).toEqual([]);
    expect(console.log).not.toHaveBeenCalled();

    clock.set(dueAt);
    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    expect(console.log).toHaveBeenCalledWith("Reminders dispatched: expired 0, sent 2, no-devices 0, not-sent 0");
    await stop();
  });

  it("schedules the reminders it's given before each dispatch, so one due already goes out in the same round", async () => {
    const { reminders, pushNotifier } = await setUp(dueAt);
    const startingSoon = { ...meetingSoon, body: "Your meeting starts soon." };
    const stop = startDispatchingReminders(reminders, {
      scheduleBeforeEachDispatch: [
        {
          name: "startingSoon",
          run: async () => {
            await reminders.schedule(alexAndSam, { key: "starting-soon", for: { kind: "household" }, dueAt, notification: startingSoon });
          },
        },
      ],
    });

    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);

    expect(pushNotifier.inboxOf(samId)).toEqual(expect.arrayContaining([meetingSoon, startingSoon]));
    await stop();
  });

  it("still runs the later passes and dispatches when a scheduling pass fails, logging only the pass and the error's name", async () => {
    const { reminders, pushNotifier } = await setUp(dueAt);
    const startingSoon = { ...meetingSoon, body: "Your meeting starts soon." };
    const stop = startDispatchingReminders(reminders, {
      scheduleBeforeEachDispatch: [
        {
          name: "lostConnection",
          run: async () => {
            throw new TypeError("connection to Postgres lost: kin-db.internal");
          },
        },
        {
          name: "startingSoon",
          run: async () => {
            await reminders.schedule(alexAndSam, { key: "starting-soon", for: { kind: "household" }, dueAt, notification: startingSoon });
          },
        },
      ],
    });

    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);

    expect(vi.mocked(console.error).mock.calls).toEqual([["Scheduling reminders failed: lostConnection, TypeError"]]);
    expect(pushNotifier.inboxOf(samId)).toEqual(expect.arrayContaining([meetingSoon, startingSoon]));
    await stop();
  });

  it("hands each scheduling pass the stop signal", async () => {
    const { reminders } = await setUp();
    const signals: AbortSignal[] = [];
    const stop = startDispatchingReminders(reminders, {
      scheduleBeforeEachDispatch: [{ name: "watching", run: async (stopping) => void signals.push(stopping) }],
    });
    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);

    await stop();

    expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
  });

  it("dispatches nothing once stopped", async () => {
    const { reminders, clock, pushNotifier } = await setUp();
    const stop = startDispatchingReminders(reminders);

    await stop();
    clock.set(dueAt);
    await vi.advanceTimersByTimeAsync(2 * DISPATCH_INTERVAL_MS);

    expect(pushNotifier.inboxOf(samId)).toEqual([]);
  });

  it("carries on after a dispatch fails, logging only the error's name", async () => {
    const { reminders, pushNotifier, remindersRepository } = await setUp(dueAt);
    const failure = Promise.reject(new TypeError("connection to Postgres lost: kin-db.internal"));
    failure.catch(() => {});
    remindersRepository.nextPendingWaitsFor(failure);
    const stop = startDispatchingReminders(reminders);

    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);
    expect(console.error).toHaveBeenCalledWith("Reminder dispatch failed: TypeError");
    expect(pushNotifier.inboxOf(samId)).toEqual([]);

    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    await stop();
  });

  it("starts no dispatch while one is still running", async () => {
    const { reminders, pushNotifier, remindersRepository } = await setUp(dueAt);
    const slow = gate();
    remindersRepository.nextPendingWaitsFor(slow.opened);
    const stop = startDispatchingReminders(reminders);

    await vi.advanceTimersByTimeAsync(2 * DISPATCH_INTERVAL_MS);
    expect(pushNotifier.inboxOf(samId)).toEqual([]);

    slow.open();
    await vi.advanceTimersByTimeAsync(0);
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    await stop();
  });

  it("stops after the batch under way has delivered, and leaves the rest", async () => {
    const { reminders, pushNotifier, remindersRepository } = await setUp(dueAt);
    for (let i = 0; i < REMINDERS_AT_ONCE; i++) {
      await reminders.schedule(alexAndSam, { key: `reminder-${i}`, for: { kind: "household" }, dueAt, notification: meetingSoon });
    }
    const release = pushNotifier.holdSends();
    const stop = startDispatchingReminders(reminders);
    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);

    let stopped = false;
    const stopping = stop().then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);

    release();
    await stopping;
    expect(pushNotifier.inboxOf(samId)).toHaveLength(REMINDERS_AT_ONCE);
    expect(await remindersRepository.allFor(alexAndSam.id)).toHaveLength(1);
  });

  it("still logs the dispatch report when the delivery check fails, and logs only the check's error name", async () => {
    const { reminders, pushNotifier } = await setUp(dueAt);
    pushNotifier.failsDeliveryChecks();
    const stop = startDispatchingReminders(reminders);

    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);

    expect(console.log).toHaveBeenCalledWith("Reminders dispatched: expired 0, sent 2, no-devices 0, not-sent 0");
    expect(vi.mocked(console.error).mock.calls).toEqual([["Push receipt check failed: Error"]]);
    await stop();
  });

  it("checks no deliveries once stopping", async () => {
    const { reminders, clock, pushNotifier } = await setUp(dueAt);
    pushNotifier.uninstallsApp(alexId);
    await pushNotifier.send(alexId, meetingSoon);
    clock.set(new Date(dueAt.getTime() + PUSH_RECEIPTS_READY_AFTER_MS));
    const release = pushNotifier.holdSends();
    const stop = startDispatchingReminders(reminders);
    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);

    const stopping = stop();
    release();
    await stopping;

    expect(await pushNotifier.send(alexId, meetingSoon)).toBe("sent");
  });
});
