import { countsOf, didAnything } from "./core";
import type { Reminders } from "./shell";

export const DISPATCH_INTERVAL_MS = 60_000;

const nameOf = (error: unknown) => (error instanceof Error ? error.name : "unknown");

export const startDispatchingReminders = (reminders: Reminders) => {
  let inFlight: Promise<void> | undefined;
  const stopping = new AbortController();
  const dispatch = async () => {
    try {
      const report = await reminders.dispatchDue(stopping.signal);
      if (didAnything(report)) console.log(`Reminders dispatched: ${countsOf(report)}`);
    } catch (error) {
      console.error(`Reminder dispatch failed: ${nameOf(error)}`);
    }
    if (stopping.signal.aborted) return;
    try {
      await reminders.checkDeliveries(stopping.signal);
    } catch (error) {
      console.error(`Push receipt check failed: ${nameOf(error)}`);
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
