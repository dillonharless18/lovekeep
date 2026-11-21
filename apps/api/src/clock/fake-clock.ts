import type { Clock } from "./ports";

// Stands still at the time a test sets, until the test moves it.
export const makeFakeClock = (start: Date) => {
  let current = start;

  const clock: Clock = { now: () => current };

  return {
    ...clock,
    set: (time: Date) => {
      current = time;
    },
  };
};
