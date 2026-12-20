import { errorNameOf } from "../logging/error-name";
import type { ProcessingReclaim } from "./processing-reclaim";

export const makeProcessingReclaimFunction = (reclaim: ProcessingReclaim) => ({
  run: async () => {
    try {
      const { enqueued } = await reclaim.reclaimStalledProcessing();
      console.log(`Processing reclaimed: ${enqueued} Meetings enqueued again`);
    } catch (error) {
      console.error(`Processing reclaim failed: ${errorNameOf(error)}`);
    }
  },
});
