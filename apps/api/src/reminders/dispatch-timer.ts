import type { Reminders } from "./shell";

const DISPATCH_INTERVAL_MS = 60_000;

const nameOf = (error: unknown) => (error instanceof Error ? error.name : "unknown");

export const startDispatchingReminders = (reminders: Pick<Reminders, "dispatchDue">) => {
  let dispatching = false;
  const dispatch = async () => {
    if (dispatching) return;
    dispatching = true;
    try {
      await reminders.dispatchDue();
    } catch (error) {
      console.error(`Reminder dispatch failed: ${nameOf(error)}`);
    } finally {
      dispatching = false;
    }
  };
  const timer = setInterval(() => void dispatch(), DISPATCH_INTERVAL_MS);
  return () => clearInterval(timer);
};
