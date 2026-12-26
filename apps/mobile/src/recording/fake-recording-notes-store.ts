import type { RecordingNote } from "./notes";
import type { RecordingNotesStore } from "./ports";

export const makeFakeRecordingNotesStore = (): RecordingNotesStore & { readonly stored: () => readonly RecordingNote[] } => {
  let notes: readonly RecordingNote[] = [];
  return {
    load: async () => notes,
    save: async (changed) => {
      notes = changed;
    },
    stored: () => notes,
  };
};
