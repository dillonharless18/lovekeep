import type { Job } from "./job";

export type WorkQueue = {
  readonly enqueue: (job: Job) => Promise<void>;
};

export type JobRunner = (job: Job) => Promise<void>;
