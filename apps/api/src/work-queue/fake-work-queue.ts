import { Job } from "./job";
import type { JobRunner, WorkQueue } from "./ports";

export const makeFakeWorkQueue = (runJob: JobRunner): WorkQueue => ({
  enqueue: async (job) => runJob(Job.parse(job)),
});
