import { dispatchRound, type DispatchOptions } from "./dispatch-round";
import type { Reminders } from "./shell";

export const DISPATCH_INTERVAL_MS = 60_000;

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
