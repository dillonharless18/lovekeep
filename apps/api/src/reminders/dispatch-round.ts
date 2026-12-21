import { errorNameOf } from "../logging/error-name";
import { countsOf, didAnything } from "./core";
import type { Reminders } from "./shell";

export type SchedulingPass = {
  readonly name: string;
  readonly run: (stopping: AbortSignal) => Promise<void>;
};

export type DispatchOptions = {
  readonly scheduleBeforeEachDispatch?: readonly SchedulingPass[];
};

const carryingOnAfter = async (work: () => Promise<void>, failureLine: (errorName: string) => string) => {
  try {
    await work();
  } catch (error) {
    console.error(failureLine(errorNameOf(error)));
  }
};

export const dispatchRound = async (reminders: Reminders, options: DispatchOptions, stopping: AbortSignal) => {
  for (const pass of options.scheduleBeforeEachDispatch ?? []) {
    await carryingOnAfter(
      () => pass.run(stopping),
      (errorName) => `Scheduling reminders failed: ${pass.name}, ${errorName}`,
    );
  }
  await carryingOnAfter(
    async () => {
      const report = await reminders.dispatchDue(stopping);
      if (didAnything(report)) console.log(`Reminders dispatched: ${countsOf(report)}`);
      if (report.givenUp.length > 0) console.error(`Reminders unreadable, given up: ${report.givenUp.join(", ")}`);
    },
    (errorName) => `Reminder dispatch failed: ${errorName}`,
  );
  if (stopping.aborted) return;
  await carryingOnAfter(
    () => reminders.checkDeliveries(stopping),
    (errorName) => `Push receipt check failed: ${errorName}`,
  );
};
