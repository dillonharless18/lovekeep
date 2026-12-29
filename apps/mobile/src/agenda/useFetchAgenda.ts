import { useCallback } from "react";
import { askForTheAgenda } from "../recording/look-at-the-meeting";
import { useRecordingNotes } from "../recording/RecordingNotesProvider";
import { useSession } from "../session/SessionProvider";

export const useFetchAgenda = () => {
  const { call } = useSession();
  const notes = useRecordingNotes();
  return useCallback(() => askForTheAgenda(call, notes), [call, notes]);
};
