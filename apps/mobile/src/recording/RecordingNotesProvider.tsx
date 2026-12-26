import type { MeetingId } from "@kin/shared";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useDeps } from "../deps";
import { useSession } from "../session/SessionProvider";
import { makeRecordingNotes, type RecordingNotes } from "./recording-notes";

type NotesOnThisPhone = Pick<RecordingNotes, "holding" | "nothingToTell"> & {
  readonly thrownAway: (meetingId: MeetingId) => ReturnType<RecordingNotes["thrownAway"]>;
  readonly tellKin: () => Promise<void>;
  readonly onDiscardTold: (listener: () => void) => () => void;
};

const NotesContext = createContext<NotesOnThisPhone | undefined>(undefined);

export const RecordingNotesProvider = ({ children }: { readonly children: ReactNode }) => {
  const { recordingNotesStore } = useDeps();
  const { call } = useSession();
  const [notes] = useState(() => makeRecordingNotes(recordingNotesStore));
  const [listeners] = useState(() => new Set<() => void>());

  const onThisPhone = useMemo<NotesOnThisPhone>(
    () => ({
      holding: notes.holding,
      nothingToTell: notes.nothingToTell,
      thrownAway: async (meetingId) => {
        const answer = await notes.thrownAway(call, meetingId);
        listeners.forEach((listener) => listener());
        return answer;
      },
      tellKin: async () => {
        await notes.tellKin(call);
      },
      onDiscardTold: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    }),
    [call, listeners, notes],
  );

  return <NotesContext.Provider value={onThisPhone}>{children}</NotesContext.Provider>;
};

export const useRecordingNotes = () => {
  const notes = useContext(NotesContext);
  if (!notes) throw new Error("useRecordingNotes used outside RecordingNotesProvider");
  return notes;
};
