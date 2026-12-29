import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useDeps } from "../deps";
import { useSession } from "../session/SessionProvider";
import { makeRecordingNotes, type NotesOnThisPhone } from "./recording-notes";

const NotesContext = createContext<NotesOnThisPhone | undefined>(undefined);

export const RecordingNotesProvider = ({ children }: { readonly children: ReactNode }) => {
  const { recordingNotesStore } = useDeps();
  const { call, state } = useSession();
  const [notes] = useState(() => makeRecordingNotes(recordingNotesStore));

  const signedOut = state.status === "signed-out";
  useEffect(() => {
    if (signedOut) notes.sessionEnded();
  }, [notes, signedOut]);

  const onThisPhone = useMemo<NotesOnThisPhone>(
    () => ({
      ...notes,
      thrownAway: (attempt) => notes.thrownAway(call, attempt),
      tellLovekeep: () => notes.tellLovekeep(call),
      tellLovekeepBeforeStart: () => notes.tellLovekeepBeforeStart(call),
    }),
    [call, notes],
  );

  return <NotesContext.Provider value={onThisPhone}>{children}</NotesContext.Provider>;
};

export const useRecordingNotes = () => {
  const notes = useContext(NotesContext);
  if (!notes) throw new Error("useRecordingNotes used outside RecordingNotesProvider");
  return notes;
};

export const useKeptRecording = () => {
  const { kept, onKeptChange } = useRecordingNotes();
  return useSyncExternalStore(onKeptChange, kept);
};
