import { errorNameOf } from "../logging/error-name";
import { Job } from "./job";
import type { JobRunner, WorkQueue } from "./ports";

export const makeFakeWorkQueue = (runJob: JobRunner) => {
  let down = false;
  const queue: WorkQueue = {
    enqueue: async (job) => {
      if (down) throw new Error("The work queue is down");
      try {
        await runJob(Job.parse(job));
      } catch (error) {
        console.error(`Job failed: ${errorNameOf(error)}`);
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

export type FakeWorkQueue = ReturnType<typeof makeFakeWorkQueue>;
