import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dueAt, meetingSoon, remindersWithOneDue } from "../reminders/dispatch-test-subject";
import { DISPATCH_INTERVAL_MS, startDispatchingReminders } from "../reminders/dispatch-timer";
import { alexAndSam } from "../testing/households";
import { hold } from "../testing/hold";
import { shutdownPlan } from "./core";
import { shutDown } from "./shell";

const [, { id: samId }] = alexAndSam.members;

const DRAIN_SECONDS = 30;
const DRAIN_MS = 30_000;
const CLOSE_DEADLINE_MS = 20_000;

// Spy: the timer logs each dispatch, and that stays out of the test output.
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const servingUntilClosed = (lastRequestAnswered: Promise<void> = Promise.resolve()) => {
  let accepting = true;
  return {
    accepting: () => accepting,
    closeServer: () => {
      accepting = false;
      return lastRequestAnswered;
    },
  };
};

const settledOf = (work: Promise<void>) => {
  let settled = false;
  void work.then(() => {
    settled = true;
  });
  return () => settled;
};

const noTimers = async () => {};

const failureReports = () => {
  const reported: unknown[] = [];
  return { reported, reportFailure: (error: unknown) => void reported.push(error) };
};

const reportFailure = (unexpected: unknown) => {
  throw unexpected;
};

describe("shutDown", () => {
  it("keeps accepting requests until the drain time ends, then closes", async () => {
    const server = servingUntilClosed();
    const finished = settledOf(shutDown(shutdownPlan({ drainSeconds: DRAIN_SECONDS }), { stopTimers: noTimers, closeServer: server.closeServer, reportFailure }));

    await vi.advanceTimersByTimeAsync(DRAIN_MS - 1);
    expect({ accepting: server.accepting(), finished: finished() }).toEqual({ accepting: true, finished: false });

    await vi.advanceTimersByTimeAsync(1);
    expect({ accepting: server.accepting(), finished: finished() }).toEqual({ accepting: false, finished: true });
  });

  it("closes at once when the plan has no drain time", async () => {
    const server = servingUntilClosed();

    await shutDown(shutdownPlan({ drainSeconds: 0 }), { stopTimers: noTimers, closeServer: server.closeServer, reportFailure });

    expect(server.accepting()).toBe(false);
  });

  it("sends no reminder that comes due while it keeps serving", async () => {
    const { reminders, pushNotifier } = await remindersWithOneDue(dueAt);
    const stopTimers = startDispatchingReminders(reminders);
    const { closeServer } = servingUntilClosed();
    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS - DRAIN_MS / 2);

    const stopping = shutDown(shutdownPlan({ drainSeconds: DRAIN_SECONDS }), { stopTimers, closeServer, reportFailure });
    await vi.advanceTimersByTimeAsync(DRAIN_MS);
    await stopping;

    expect(pushNotifier.inboxOf(samId)).toEqual([]);
  });

  it("closes on time while a dispatch is still running, and waits for it to finish", async () => {
    const { reminders, pushNotifier } = await remindersWithOneDue(dueAt);
    const releaseSends = pushNotifier.holdSends();
    const stopTimers = startDispatchingReminders(reminders);
    const server = servingUntilClosed();
    await vi.advanceTimersByTimeAsync(DISPATCH_INTERVAL_MS);

    const finished = settledOf(shutDown(shutdownPlan({ drainSeconds: DRAIN_SECONDS }), { stopTimers, closeServer: server.closeServer, reportFailure }));
    await vi.advanceTimersByTimeAsync(DRAIN_MS);
    expect({ accepting: server.accepting(), finished: finished() }).toEqual({ accepting: false, finished: false });

    releaseSends();
    await vi.advanceTimersByTimeAsync(0);
    expect(finished()).toBe(true);
    expect(pushNotifier.inboxOf(samId)).toEqual([meetingSoon]);
  });

  it.each([
    { how: "rejects", failToStop: (failure: Error) => Promise.reject(failure) },
    {
      how: "throws",
      failToStop: (failure: Error) => {
        throw failure;
      },
    },
  ])("reports a timer stop that $how, and still serves for the drain time and closes", async ({ failToStop }) => {
    const server = servingUntilClosed();
    const { reported, reportFailure } = failureReports();
    const failure = new TypeError("connection to the queue lost");
    const stopTimers = () => failToStop(failure);
    const finished = settledOf(
      shutDown(shutdownPlan({ drainSeconds: DRAIN_SECONDS }), { stopTimers, closeServer: server.closeServer, reportFailure }),
    );

    await vi.advanceTimersByTimeAsync(DRAIN_MS - 1);
    expect({ reported, accepting: server.accepting() }).toEqual({ reported: [failure], accepting: true });

    await vi.advanceTimersByTimeAsync(1);
    expect({ reported, accepting: server.accepting(), finished: finished() }).toEqual({
      reported: [failure],
      accepting: false,
      finished: true,
    });
  });

  it("waits for open requests at most the close deadline, counted from when it closes", async () => {
    const neverAnswered = hold();
    const { closeServer } = servingUntilClosed(neverAnswered.released);
    const finished = settledOf(shutDown(shutdownPlan({ drainSeconds: DRAIN_SECONDS }), { stopTimers: noTimers, closeServer, reportFailure }));

    await vi.advanceTimersByTimeAsync(DRAIN_MS + CLOSE_DEADLINE_MS - 1);
    expect(finished()).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(finished()).toBe(true);
  });
});
