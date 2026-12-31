import { systemClock } from "../clock/system-clock";
import { makePostgresMeetingsRepository } from "../meetings/postgres-meetings-repository";
import { makeProcessingReclaim } from "../meetings/processing-reclaim";
import { makeProcessingReclaimFunction } from "../meetings/processing-reclaim-function";
import { connectDatabase } from "../postgres/database";
import { makeStorageQueueWorkQueue } from "../work-queue/storage-queue-work-queue";
import type { ProcessingReclaimFunctionConfig } from "./config";

export const composeProcessingReclaimFunction = (config: ProcessingReclaimFunctionConfig) => {
  const db = connectDatabase({ kind: "url", url: config.databaseUrl });
  const reclaim = makeProcessingReclaim({
    meetingsRepository: makePostgresMeetingsRepository(db),
    workQueue: makeStorageQueueWorkQueue(config.workQueue),
    clock: systemClock,
  });
  return { ...makeProcessingReclaimFunction(reclaim), close: () => db.destroy() };
};
