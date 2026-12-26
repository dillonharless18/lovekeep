import { ReminderId } from "@lovekeep/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alexAndSam } from "../testing/households";
import { PUSH_RECEIPTS_READY_AFTER_MS } from "./core";
import { makeDispatchFunction, TERMINATION_BUDGET_MS } from "./dispatch-function";
import { BOTH_MEMBERS_REMINDED, dueAt, meetingSoon, remindersWithOneDue } from "./dispatch-test-subject";
import { REMINDERS_AT_ONCE } from "./shell";

const [{ id: alexId }, { id: samId }] = alexAndSam.members;

const setUp = () => remindersWithOneDue(dueAt);

const withAlexsPushAwaitingItsReceipt = async ({ clock, pushNotifier }: Awaited<ReturnType<typeof setUp>>) => {
  pushNotifier.uninstallsApp(alexId);
  await pushNotifier.send(alexId, meetingSoon);
  clock.set(new Date(dueAt.getTime() + PUSH_RECEIPTS_READY_AFTER_MS));
};

// Spies: the log is where each run reports, and it stays out of the test output.
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("makeDispatchFunction", () => {
  it("dispatches the due reminders each run, logs only the report's counts, then checks deliveries", async () => {
    const subject = await setUp();
    await withAlexsPushAwaitingItsReceipt(subject);
    const dispatch = makeDispatchFunction(subject.reminders);

    await dispatch.run();

    expect(subject.pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    expect(console.log).toHaveBeenCalledWith(BOTH_MEMBERS_REMINDED);
    expect(await subject.pushNotifier.send(alexId, meetingSoon)).toBe("no-devices");
  });

  it("runs the scheduling passes it's given before the dispatch, each handed the stop signal", async () => {
    const { reminders, pushNotifier } = await setUp();
    const startingSoon = { ...meetingSoon, body: "Your meeting starts soon." };
    const signals: AbortSignal[] = [];
    const dispatch = makeDispatchFunction(reminders, {
      scheduleBeforeEachDispatch: [
        {
          name: "startingSoon",
          run: async (stopping) => {
            signals.push(stopping);
            await reminders.schedule(alexAndSam, { key: "starting-soon", for: { kind: "household" }, dueAt, notification: startingSoon });
          },
        },
      ],
    });

    await dispatch.run();
    await dispatch.terminate();

    expect(pushNotifier.inboxOf(samId)).toEqual(expect.arrayContaining([meetingSoon, startingSoon]));
    expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
  });

  it("logs the dispatch's report before it checks deliveries", async () => {
    const subject = await setUp();
    await withAlexsPushAwaitingItsReceipt(subject);
    const release = subject.pushNotifier.holdChecks();
    const dispatch = makeDispatchFunction(subject.reminders);
    const running = dispatch.run();

    await vi.waitFor(() => expect(console.log).toHaveBeenCalledWith(BOTH_MEMBERS_REMINDED));
    release();
    await running;

    expect(await subject.pushNotifier.send(alexId, meetingSoon)).toBe("no-devices");
  });

  it("still logs the report when the delivery check fails, and logs only the check's error name", async () => {
    const { reminders, pushNotifier } = await setUp();
    pushNotifier.failsDeliveryChecks();
    const dispatch = makeDispatchFunction(reminders);

    await dispatch.run();

    expect(console.log).toHaveBeenCalledWith(BOTH_MEMBERS_REMINDED);
    expect(vi.mocked(console.error).mock.calls).toEqual([["Push receipt check failed: Error"]]);
  });

  it("logs only the ids of the reminders it gave up, and still sends the others", async () => {
    const { reminders, pushNotifier, remindersRepository } = await setUp();
    const [held] = await remindersRepository.allFor(alexAndSam.id);
    if (!held) throw new Error("no reminder held");
    const unreadableId = ReminderId.parse("00000000-0000-4000-8000-0000000000ff");
    remindersRepository.storeUnreadable({ ...held, id: unreadableId, key: "unreadable" }, "recipients");

    await makeDispatchFunction(reminders).run();

    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
    expect(console.log).toHaveBeenCalledWith(
      "Reminders dispatched: expired 0, sent 2, no-devices 0, not-sent 0, given up 1",
    );
    expect(vi.mocked(console.error).mock.calls).toEqual([[`Reminders unreadable, given up: ${unreadableId}`]]);
  });

  it("on termination, ends the run after the batch under way has delivered, and leaves the rest", async () => {
    const { reminders, pushNotifier, remindersRepository } = await setUp();
    for (let i = 0; i < REMINDERS_AT_ONCE; i++) {
      await reminders.schedule(alexAndSam, { key: `reminder-${i}`, for: { kind: "household" }, dueAt, notification: meetingSoon });
    }
    const release = pushNotifier.holdSends();
    const dispatch = makeDispatchFunction(reminders);
    const running = dispatch.run();
    await vi.waitFor(async () => expect(await remindersRepository.allFor(alexAndSam.id)).toHaveLength(1));

    const terminating = dispatch.terminate();
    release();
    await Promise.all([running, terminating]);

    expect(pushNotifier.inboxOf(samId)).toHaveLength(REMINDERS_AT_ONCE);
    expect(await remindersRepository.allFor(alexAndSam.id)).toHaveLength(1);
  });

  it("on termination, stops a delivery check under way before it settles anything", async () => {
    const subject = await setUp();
    await withAlexsPushAwaitingItsReceipt(subject);
    const release = subject.pushNotifier.holdChecks();
    const dispatch = makeDispatchFunction(subject.reminders);
    const running = dispatch.run();
    await vi.waitFor(() => expect(subject.pushNotifier.inboxOf(samId)).toEqual([meetingSoon]));

    const terminating = dispatch.terminate();
    release();
    await Promise.all([running, terminating]);

    expect(await subject.pushNotifier.send(alexId, meetingSoon)).toBe("sent");
  });

  it("runs nothing once terminated", async () => {
    const { reminders, pushNotifier } = await setUp();
    const dispatch = makeDispatchFunction(reminders);

    await dispatch.terminate();
    await dispatch.run();

    expect(pushNotifier.inboxOf(samId)).toEqual([]);
  });

  it("gives up waiting for a run that hasn't ended within the termination budget", async () => {
    vi.useFakeTimers();
    const { reminders } = await setUp();
    const dispatch = makeDispatchFunction(reminders, {
      scheduleBeforeEachDispatch: [{ name: "neverEnds", run: () => new Promise<void>(() => {}) }],
    });
    void dispatch.run();

    let terminated = false;
    const terminating = dispatch.terminate().then(() => {
      terminated = true;
    });
    await vi.advanceTimersByTimeAsync(TERMINATION_BUDGET_MS - 1);
    expect(terminated).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await terminating;
    expect(terminated).toBe(true);
  });
});
