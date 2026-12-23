import type { Clock } from "./ports";

export type FakeClock = Clock & { readonly advance: (milliseconds: number) => void };

export const makeFakeClock = (at: Date): FakeClock => {
  let now = at;
  return {
    now: () => now,
    advance: (milliseconds) => {
      now = new Date(now.getTime() + milliseconds);
    },
  };
};
