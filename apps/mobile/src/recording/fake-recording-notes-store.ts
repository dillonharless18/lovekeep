import type { RecordingNote } from "./notes";
import { makeHold } from "../test-support/hold";
import type { RecordingNotesStore } from "./ports";

export const makeFakeRecordingNotesStore = () => {
  let notes: readonly RecordingNote[] = [];
  const saves = makeHold();
  const store: RecordingNotesStore = {
    load: async () => notes,
    save: async (changed) => {
      await saves.released();
      notes = changed;
    },
  };
  return {
    ...store,
    stored: () => notes,
    holdSaves: saves.hold,
  };
};
