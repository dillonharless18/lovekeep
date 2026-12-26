import type { MeetingId } from "@kin/shared";
import type { Session } from "../session/SessionProvider";
import { tellsAgainAfter, withNote, withoutNote, withoutNotesOn, type DiscardAnswer, type RecordingNote } from "./notes";
import type { RecordingNotesStore } from "./ports";

export const makeRecordingNotes = (store: RecordingNotesStore) => {
  let stored: Promise<readonly RecordingNote[]> | undefined;
  const heldNow = new Set<MeetingId>();

  const change = (next: (notes: readonly RecordingNote[]) => readonly RecordingNote[]) => {
    stored = (stored ?? store.load()).then(async (notes) => {
      const changed = next(notes);
      await store.save(changed);
      return changed;
    });
    return stored;
  };

  const tellKin = async (call: Session["call"]) => {
    const notes = await (stored ??= store.load());
    const thrownAway = notes.filter(({ meetingId }) => !heldNow.has(meetingId));
    return Promise.all(
      thrownAway.map(async (note) => {
        const answer: DiscardAnswer = await call((api, token) => api.discardRecording(token, note.meetingId, note.slotNumber));
        if (!tellsAgainAfter(answer)) await change((current) => withoutNote(current, note));
        return { note, answer };
      }),
    );
  };

  return {
    holding: async (note: RecordingNote) => {
      heldNow.add(note.meetingId);
      await change((notes) => withNote(notes, note));
    },
    nothingToTell: async (meetingId: MeetingId) => {
      heldNow.delete(meetingId);
      await change((notes) => withoutNotesOn(notes, meetingId));
    },
    thrownAway: async (call: Session["call"], meetingId: MeetingId): Promise<DiscardAnswer | undefined> => {
      heldNow.delete(meetingId);
      return (await tellKin(call)).find(({ note }) => note.meetingId === meetingId)?.answer;
    },
    tellKin,
  };
};

export type RecordingNotes = ReturnType<typeof makeRecordingNotes>;
