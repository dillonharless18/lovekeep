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

export const dispatchRound = async (reminders: Reminders, options: DispatchOptions, stopping: AbortSignal) => {
  for (const pass of options.scheduleBeforeEachDispatch ?? []) {
    try {
      await pass.run(stopping);
    } catch (error) {
      console.error(`Scheduling reminders failed: ${pass.name}, ${errorNameOf(error)}`);
    }
  }
  try {
    const report = await reminders.dispatchDue(stopping);
    if (didAnything(report)) console.log(`Reminders dispatched: ${countsOf(report)}`);
  } catch (error) {
    console.error(`Reminder dispatch failed: ${errorNameOf(error)}`);
  }
  if (stopping.aborted) return;
  try {
    await reminders.checkDeliveries(stopping);
  } catch (error) {
    console.error(`Push receipt check failed: ${errorNameOf(error)}`);
  }
};

export const startDispatchingReminders = (reminders: Reminders, options: DispatchOptions = {}) => {
  let inFlight: Promise<void> | undefined;
  const stopping = new AbortController();
  const timer = setInterval(() => {
    if (inFlight) return;
    inFlight = dispatchRound(reminders, options, stopping.signal).finally(() => {
      inFlight = undefined;
    });
  }, DISPATCH_INTERVAL_MS);

  return async () => {
    stopping.abort();
    clearInterval(timer);
    await inFlight;
  };
};
