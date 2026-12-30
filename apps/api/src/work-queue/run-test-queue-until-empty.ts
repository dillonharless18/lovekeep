import type { WorkQueueReader } from "./ports";
import { startWorkLoop, type WorkLoopDeps } from "./work-loop";

export const EMPTY_ANSWERS_TO_TRUST = 2;
const LONGEST_MS = 40_000;

export const runTestQueueUntilEmpty = async (deps: WorkLoopDeps) => {
  const giveUpAt = deps.clock.now().getTime() + LONGEST_MS;
  let emptyInARow = 0;
  let settle: (error?: unknown) => void = () => {};
  const emptied = new Promise<void>((resolve, reject) => {
    settle = (error) => (error === undefined ? resolve() : reject(error));
  });
  const reader: WorkQueueReader = {
    ...deps.reader,
    takeNext: async (terms) => {
      try {
        if (emptyInARow < EMPTY_ANSWERS_TO_TRUST && deps.clock.now().getTime() >= giveUpAt) throw new Error("The queue didn't empty in time");
        const held = await deps.reader.takeNext(terms);
        emptyInARow = held ? 0 : emptyInARow + 1;
        if (emptyInARow === EMPTY_ANSWERS_TO_TRUST) settle();
        return held;
      } catch (error) {
        settle(error);
        throw error;
      }
    },
  };
  const stop = startWorkLoop({ ...deps, reader });
  try {
    await emptied;
  } finally {
    await stop();
  }
};
