import type { Clock } from "./ports";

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
