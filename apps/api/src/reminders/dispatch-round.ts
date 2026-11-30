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
