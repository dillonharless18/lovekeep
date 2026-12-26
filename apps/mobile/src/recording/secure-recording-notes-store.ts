import * as SecureStore from "expo-secure-store";
import { notesStoredAs } from "./notes";
import type { RecordingNotesStore } from "./ports";

const KEY = "lovekeep.recording-notes";

export const secureRecordingNotesStore: RecordingNotesStore = {
  load: async () => notesStoredAs(await SecureStore.getItemAsync(KEY).catch(() => null)),
  save: async (notes) => {
    await SecureStore.setItemAsync(KEY, JSON.stringify(notes)).catch(() => undefined);
  },
};
