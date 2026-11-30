import { errorNameOf } from "../logging/error-name";
import type { Meetings } from "./shell";

export const makeAudioSweepFunction = (meetings: Pick<Meetings, "sweepAudioWithoutHousehold">) => ({
  run: async () => {
    try {
      const report = await meetings.sweepAudioWithoutHousehold();
      if (report.kind === "refused") {
        console.error("Audio sweep refused: every Household holding audio is gone");
        return;
      }
      console.log(`Audio swept: ${report.swept} Households gone, ${report.goneWithKeptAudio} gone with kept audio left`);
    } catch (error) {
      console.error(`Audio sweep failed: ${errorNameOf(error)}`);
    }
  },
});
