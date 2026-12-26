import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useDeps } from "../deps";
import { useSession } from "../session/SessionProvider";
import { makeRecordingNotes, type NotesOnThisPhone } from "./recording-notes";

const NotesContext = createContext<NotesOnThisPhone | undefined>(undefined);

export const RecordingNotesProvider = ({ children }: { readonly children: ReactNode }) => {
  const { recordingNotesStore } = useDeps();
  const { call } = useSession();
  const [notes] = useState(() => makeRecordingNotes(recordingNotesStore));

  const onThisPhone = useMemo<NotesOnThisPhone>(
    () => ({
      ...notes,
      thrownAway: (meetingId) => notes.thrownAway(call, meetingId),
      tellKin: async () => {
        await notes.tellKin(call);
      },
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
