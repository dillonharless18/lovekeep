import { dispatchRound, type DispatchOptions } from "./dispatch-round";
import type { Reminders } from "./shell";

// The Node.js model gives an invocation no cancellation signal. appTerminate hooks get a limited
// time, which the docs don't state, and don't run in every scenario:
// https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-node#hooks
// So the hook stops the run and waits for it no longer than the API waits on SIGTERM.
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
  // One slot is enough: a timer trigger runs once across instances and "will not trigger again
  // if there is an outstanding invocation still running":
  // https://learn.microsoft.com/en-us/azure/azure-functions/functions-bindings-timer#scale-out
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
