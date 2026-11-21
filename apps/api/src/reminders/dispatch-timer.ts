import type { DispatchReport } from "./core";
import type { Reminders } from "./shell";

export const DISPATCH_INTERVAL_MS = 60_000;

const nameOf = (error: unknown) => (error instanceof Error ? error.name : "unknown");

const didAnything = ({ expired, deliveries }: DispatchReport) =>
  expired + deliveries.sent + deliveries["no-devices"] + deliveries["not-sent"] > 0;

const countsOf = ({ expired, deliveries }: DispatchReport) =>
  `expired ${expired}, sent ${deliveries.sent}, no-devices ${deliveries["no-devices"]}, not-sent ${deliveries["not-sent"]}`;

export const startDispatchingReminders = (reminders: Reminders) => {
  let inFlight: Promise<void> | undefined;
  const dispatch = async () => {
    try {
      const report = await reminders.dispatchDue();
      if (didAnything(report)) console.log(`Reminders dispatched: ${countsOf(report)}`);
    } catch (error) {
      console.error(`Reminder dispatch failed: ${nameOf(error)}`);
    }
  };
  const timer = setInterval(() => {
    if (inFlight) return;
    inFlight = dispatch().finally(() => {
      inFlight = undefined;
    });
  }, DISPATCH_INTERVAL_MS);

  return async () => {
    clearInterval(timer);
    await inFlight;
  };
};
