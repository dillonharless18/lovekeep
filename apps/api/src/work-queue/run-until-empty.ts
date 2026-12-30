import type { WorkQueueReader } from "./ports";
import { startWorkLoop, type WorkLoopDeps } from "./work-loop";

const EMPTY_ANSWERS_TO_TRUST = 2;

export const runUntilEmpty = async (deps: WorkLoopDeps) => {
  let emptyInARow = 0;
  let settle: (error?: unknown) => void = () => {};
  const emptied = new Promise<void>((resolve, reject) => {
    settle = (error) => (error === undefined ? resolve() : reject(error));
  });
  const reader: WorkQueueReader = {
    ...deps.reader,
    takeNext: async (terms) => {
      try {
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
