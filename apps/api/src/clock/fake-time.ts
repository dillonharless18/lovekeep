import type { Clock, Pause } from "./ports";

type Sleeper = { readonly until: number; readonly wake: () => void };

export const makeFakeTime = (start: Date): Clock & { readonly pause: Pause } => {
  let current = start.getTime();
  let sleepers: readonly Sleeper[] = [];
  let isPassing = false;

  const passToNextWaking = () => {
    isPassing = false;
    const [next, ...rest] = sleepers.toSorted((one, other) => one.until - other.until);
    if (!next) return;
    sleepers = rest;
    current = next.until;
    next.wake();
    letTimePass();
  };
  const letTimePass = () => {
    if (isPassing) return;
    isPassing = true;
    setImmediate(passToNextWaking);
  };

  return {
    now: () => new Date(current),
    pause: (ms, cutShort) =>
      new Promise((resolve) => {
        if (cutShort?.aborted) return resolve();
        const sleeper = { until: current + ms, wake: resolve };
        sleepers = [...sleepers, sleeper];
        cutShort?.addEventListener("abort", () => {
          sleepers = sleepers.filter((other) => other !== sleeper);
          resolve();
        });
        letTimePass();
      }),
  };
};
