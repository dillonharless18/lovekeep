import type { MeetingId } from "@kin/shared";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useDeps } from "../deps";
import { useSession } from "../session/SessionProvider";
import { makeRecordingNotes, type RecordingNotes } from "./recording-notes";

type NotesOnThisPhone = Pick<RecordingNotes, "holding" | "nothingToTell"> & {
  readonly thrownAway: (meetingId: MeetingId) => ReturnType<RecordingNotes["thrownAway"]>;
  readonly tellKin: () => Promise<void>;
  readonly discardsTold: number;
};

const NotesContext = createContext<NotesOnThisPhone | undefined>(undefined);

export const RecordingNotesProvider = ({ children }: { readonly children: ReactNode }) => {
  const { recordingNotesStore } = useDeps();
  const { call } = useSession();
  const [notes] = useState(() => makeRecordingNotes(recordingNotesStore));
  const [discardsTold, setDiscardsTold] = useState(0);

  const onThisPhone = useMemo(
    () => ({
      holding: notes.holding,
      nothingToTell: notes.nothingToTell,
      thrownAway: async (meetingId: MeetingId) => {
        const answer = await notes.thrownAway(call, meetingId);
        setDiscardsTold((told) => told + 1);
        return answer;
      },
      tellKin: async () => {
        await notes.tellKin(call);
      },
    }),
    [call, notes],
  );
  const value = useMemo(() => ({ ...onThisPhone, discardsTold }), [discardsTold, onThisPhone]);

  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>;
};

export const useRecordingNotes = () => {
  const notes = useContext(NotesContext);
  if (!notes) throw new Error("useRecordingNotes used outside RecordingNotesProvider");
  return notes;
};
