import { makeFakeWorkQueue } from "./fake-work-queue";
import type { Job } from "./job";
import { describeWorkQueue } from "./work-queue.shared-suite";

describeWorkQueue("in-memory fake that runs each job inline", async () => {
  const ran: Job[] = [];
  const queue = makeFakeWorkQueue(async (job) => {
    ran.push(job);
  });
  return { queue, ranJobs: async () => ran };
});
