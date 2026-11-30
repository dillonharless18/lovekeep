import { Job } from "./job";
import type { JobRunner } from "./ports";

export const handleQueuedWork =
  (runJob: JobRunner) =>
  async (message: unknown): Promise<void> => {
    const parsed = Job.safeParse(message);
    if (!parsed.success) throw new Error("A queued message isn't a job");
    await runJob(parsed.data);
  };
