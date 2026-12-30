import { makeFakeClock } from "./fake-clock";
import type { Clock, Pause } from "./ports";

const READS_WITHOUT_TIME_PASSING = 10_000;

type Sleeper = { readonly until: number; readonly wake: () => void };

export const makeFakeTime = (start: Date): Clock & { readonly pause: Pause } => {
  const clock = makeFakeClock(start);
  let reads = 0;
  let sleepers: readonly Sleeper[] = [];
  let isPassing = false;

  const passToNextWaking = () => {
    isPassing = false;
    const [next, ...rest] = sleepers.toSorted((one, other) => one.until - other.until);
    if (!next) return;
    sleepers = rest;
    clock.set(new Date(next.until));
    reads = 0;
    next.wake();
    letTimePass();
  };
  const letTimePass = () => {
    if (isPassing) return;
    isPassing = true;
    setImmediate(passToNextWaking);
  };

  return {
    now: () => {
      reads += 1;
      if (reads > READS_WITHOUT_TIME_PASSING) throw new Error("The time was read over and over without passing");
      return clock.now();
    },
    pause: (ms, cutShort) =>
      new Promise((resolve) => {
        if (cutShort?.aborted) return resolve();
        const sleeper = { until: clock.now().getTime() + ms, wake: resolve };
        sleepers = [...sleepers, sleeper];
        cutShort?.addEventListener("abort", () => {
          sleepers = sleepers.filter((other) => other !== sleeper);
          resolve();
        });
        letTimePass();
      }),
  };
};
