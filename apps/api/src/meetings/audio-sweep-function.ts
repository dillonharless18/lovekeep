import { errorNameOf } from "../logging/error-name";
import type { AudioSweepOperations } from "./audio-sweep";

export const makeAudioSweepFunction = (sweep: AudioSweepOperations) => ({
  run: async () => {
    try {
      const report = await sweep.sweepUnusedAudio();
      if (report.kind === "refused") {
        console.error("Audio sweep refused: every Household holding audio is gone");
        return;
      }
      console.log(`Audio swept: ${report.swept} Households gone, ${report.goneWithKeptAudio} gone with kept audio left, ${report.meetingsCleared} Meetings cleared of unused audio`);
      if (report.goneWithKeptAudio > 0) {
        console.error(`Audio sweep found gone Households with kept audio: ${report.goneWithKeptAudio}`);
      }
      if (report.unmatched > 0) console.error(`Audio sweep found audio it can't match to a Meeting: ${report.unmatched}`);
      if (report.failed > 0) console.error(`Audio sweep failures left for the next run: ${report.failed}`);
    } catch (error) {
      console.error(`Audio sweep failed: ${errorNameOf(error)}`);
    }
  },
});
