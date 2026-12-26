import type { MeetingId } from "@kin/shared";
import type { Session } from "../session/SessionProvider";
import type { RecordingFate } from "./core";
import {
  tellsAgainAfter,
  withNote,
  withoutNote,
  withoutNotesOn,
  type DiscardAnswer,
  type RecordingNote,
  type RecordingThrownAway,
} from "./notes";
import type { RecordingNotesStore } from "./ports";

export const makeRecordingNotes = (store: RecordingNotesStore) => {
  let stored: Promise<readonly RecordingNote[]> | undefined;
  const heldNow = new Set<MeetingId>();
  const beingTold = new Map<RecordingNote, Promise<DiscardAnswer>>();
  const listeners = new Set<(thrownAway: RecordingThrownAway) => void>();
  const announce = (thrownAway: RecordingThrownAway) => listeners.forEach((listener) => listener(thrownAway));

  const change = (next: (notes: readonly RecordingNote[]) => readonly RecordingNote[]) => {
    stored = (stored ?? store.load()).then(async (notes) => {
      const changed = next(notes);
      await store.save(changed);
      return changed;
    });
    return stored;
  };

  const tell = async (call: Session["call"], note: RecordingNote) => {
    const { meetingId, slotNumber } = note;
    const answer: DiscardAnswer = await call((api, token) => api.discardRecording(token, meetingId, slotNumber));
    if (!tellsAgainAfter(answer)) await change((current) => withoutNote(current, note));
    announce({ meetingId, answer });
    return answer;
  };

  const tellOnce = (call: Session["call"], note: RecordingNote) => {
    const underWay = beingTold.get(note);
    if (underWay) return underWay;
    const telling = tell(call, note).finally(() => beingTold.delete(note));
    beingTold.set(note, telling);
    return telling;
  };

  const tellKin = async (call: Session["call"]) => {
    const notes = await (stored ??= store.load());
    const thrownAway = notes.filter(({ meetingId }) => !heldNow.has(meetingId));
    thrownAway.forEach(({ meetingId }) => announce({ meetingId }));
    return Promise.all(thrownAway.map(async (note) => ({ note, answer: await tellOnce(call, note) })));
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
    onRecordingThrownAway: (listener: (thrownAway: RecordingThrownAway) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
};

export type RecordingNotes = ReturnType<typeof makeRecordingNotes>;

export type NotesOnThisPhone = Pick<RecordingNotes, "holding" | "nothingToTell" | "onRecordingThrownAway"> & {
  readonly thrownAway: (meetingId: MeetingId) => ReturnType<RecordingNotes["thrownAway"]>;
  readonly tellKin: () => Promise<void>;
};

export const settleNote = async (
  notes: Pick<NotesOnThisPhone, "nothingToTell" | "thrownAway">,
  meetingId: MeetingId,
  fate: Exclude<RecordingFate, "held">,
): Promise<void> => {
  await (fate === "thrown-away" ? notes.thrownAway(meetingId) : notes.nothingToTell(meetingId));
};
