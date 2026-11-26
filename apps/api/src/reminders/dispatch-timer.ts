import { errorNameOf } from "../logging/error-name";
import { countsOf, didAnything } from "./core";
import type { Reminders } from "./shell";

export const DISPATCH_INTERVAL_MS = 60_000;

export type SchedulingPass = {
  readonly name: string;
  readonly run: (stopping: AbortSignal) => Promise<void>;
};

export type DispatchOptions = {
  readonly scheduleBeforeEachDispatch?: readonly SchedulingPass[];
};

export const startDispatchingReminders = (reminders: Reminders, options: DispatchOptions = {}) => {
  let inFlight: Promise<void> | undefined;
  const stopping = new AbortController();
  const dispatch = async () => {
    for (const pass of options.scheduleBeforeEachDispatch ?? []) {
      try {
        await pass.run(stopping.signal);
      } catch (error) {
        console.error(`Scheduling reminders failed: ${pass.name}, ${errorNameOf(error)}`);
      }
    }
    try {
      const report = await reminders.dispatchDue(stopping.signal);
      if (didAnything(report)) console.log(`Reminders dispatched: ${countsOf(report)}`);
    } catch (error) {
      console.error(`Reminder dispatch failed: ${errorNameOf(error)}`);
    }
    if (stopping.signal.aborted) return;
    try {
      await reminders.checkDeliveries(stopping.signal);
    } catch (error) {
      console.error(`Push receipt check failed: ${errorNameOf(error)}`);
    }
  };
  const timer = setInterval(() => {
    if (inFlight) return;
    inFlight = dispatch().finally(() => {
      inFlight = undefined;
    });
  }, DISPATCH_INTERVAL_MS);

  return async () => {
    stopping.abort();
    clearInterval(timer);
    await inFlight;
  };
};
