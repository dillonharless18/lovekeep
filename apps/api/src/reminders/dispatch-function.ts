import { dispatchRound, type DispatchOptions } from "./dispatch-round";
import type { Reminders } from "./shell";

export const TERMINATION_BUDGET_MS = 20_000;

const budgetElapsed = () => {
  let timer: NodeJS.Timeout | undefined;
  const elapsed = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, TERMINATION_BUDGET_MS);
  });
  return { elapsed, cancel: () => clearTimeout(timer) };
};

export const makeDispatchFunction = (reminders: Reminders, options: DispatchOptions = {}) => {
  const stopping = new AbortController();
  let inFlight: Promise<void> | undefined;

  return {
    run: async () => {
      if (stopping.signal.aborted) return;
      inFlight = dispatchRound(reminders, options, stopping.signal);
      try {
        await inFlight;
      } finally {
        inFlight = undefined;
      }
    },
    terminate: async () => {
      stopping.abort();
      if (!inFlight) return;
      const budget = budgetElapsed();
      await Promise.race([inFlight, budget.elapsed]);
      budget.cancel();
    },
  };
};
