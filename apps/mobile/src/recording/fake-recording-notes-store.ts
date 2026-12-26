import type { RecordingNote } from "./notes";
import type { RecordingNotesStore } from "./ports";

export const makeFakeRecordingNotesStore = () => {
  let notes: readonly RecordingNote[] = [];
  let savesHeld: Promise<void> | undefined;
  const store: RecordingNotesStore = {
    load: async () => notes,
    save: async (changed) => {
      await savesHeld;
      notes = changed;
    },
  };
  return {
    ...store,
    stored: () => notes,
    holdSaves: () => {
      let release = () => {};
      savesHeld = new Promise<void>((released) => (release = released));
      return release;
    },
  };
};
