import { errorNameOf } from "../logging/error-name";
import { Job } from "./job";
import type { JobRunner, WorkQueue } from "./ports";

export const makeFakeWorkQueue = (runJob: JobRunner, log: (line: string) => void = (line) => console.error(line)) => {
  let down = false;
  const queue: WorkQueue = {
    enqueue: async (job) => {
      if (down) throw new Error("The work queue is down");
      try {
        await runJob(Job.parse(job));
      } catch (error) {
        log(`Job failed: ${errorNameOf(error)}`);
      }
    },
  };
  return {
    ...queue,
    goesDown: () => {
      down = true;
    },
    comesBack: () => {
      down = false;
    },
  };
};

export const makeIdleWorkQueue = () => makeFakeWorkQueue(async () => {});

export type FakeWorkQueue = ReturnType<typeof makeFakeWorkQueue>;
