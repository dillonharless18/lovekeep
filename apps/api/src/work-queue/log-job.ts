import type { JobRunner } from "./ports";

export const logJob: JobRunner = async (job) => {
  console.log(`Job received: ${job.kind}, Meeting ${job.meetingId}`);
};
