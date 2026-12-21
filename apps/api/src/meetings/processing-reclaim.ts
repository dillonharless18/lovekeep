import type { Clock } from "../clock/ports";
import type { WorkQueue } from "../work-queue/ports";
import { decideProcessingReclaim } from "./core";
import type { MeetingsRepository } from "./ports";

export const PROCESSING_RECLAIM_BATCH = 100;

export type ProcessingReclaimDeps = {
  readonly meetingsRepository: Pick<MeetingsRepository, "stalledProcessing">;
  readonly workQueue: WorkQueue;
  readonly clock: Clock;
};

export const makeProcessingReclaim = ({ meetingsRepository, workQueue, clock }: ProcessingReclaimDeps) => ({
  reclaimStalledProcessing: async (): Promise<{ readonly enqueued: number }> => {
    const now = clock.now();
    const stalled = await meetingsRepository.stalledProcessing(now, PROCESSING_RECLAIM_BATCH);
    const jobs = decideProcessingReclaim(stalled, now);
    for (const job of jobs) await workQueue.enqueue(job);
    return { enqueued: jobs.length };
  },
});

export type ProcessingReclaim = ReturnType<typeof makeProcessingReclaim>;
