import { err, type MeetingId } from "@kin/shared";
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

export type RecordingAttempt = { readonly meetingId: MeetingId };

const KIN_ANSWERS_WITHIN_MS = 10_000;

const unreachableIfSlow = async (answer: Promise<DiscardAnswer>): Promise<DiscardAnswer> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeUp = new Promise<DiscardAnswer>((resolve) => {
    timer = setTimeout(() => resolve(err("unreachable")), KIN_ANSWERS_WITHIN_MS);
  });
  return Promise.race([answer, timeUp]).finally(() => clearTimeout(timer));
};

export const makeRecordingNotes = (store: RecordingNotesStore) => {
  let stored: Promise<readonly RecordingNote[]> | undefined;
  const attemptNow = new Map<MeetingId, RecordingAttempt>();
  const isLatest = (attempt: RecordingAttempt) => attemptNow.get(attempt.meetingId) === attempt;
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
    const answer = await unreachableIfSlow(call((api, token) => api.discardRecording(token, meetingId, slotNumber)));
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
    const thrownAway = notes.filter(({ meetingId }) => !attemptNow.has(meetingId));
    thrownAway.forEach(({ meetingId }) => announce({ meetingId }));
    return Promise.all(thrownAway.map(async (note) => ({ note, answer: await tellOnce(call, note) })));
  };

  return {
    attempt: (meetingId: MeetingId): RecordingAttempt => {
      const attempt = { meetingId };
      attemptNow.set(meetingId, attempt);
      return attempt;
    },
    isLatest,
    notStarted: ({ meetingId }: RecordingAttempt) => void attemptNow.delete(meetingId),
    holding: async (attempt: RecordingAttempt, slotNumber: number) => {
      if (!isLatest(attempt)) return;
      await change((notes) => withNote(notes, { meetingId: attempt.meetingId, slotNumber }));
    },
    nothingToTell: async (attempt: RecordingAttempt) => {
      if (!isLatest(attempt)) return;
      attemptNow.delete(attempt.meetingId);
      await change((notes) => withoutNotesOn(notes, attempt.meetingId));
    },
    thrownAway: async (call: Session["call"], attempt: RecordingAttempt): Promise<DiscardAnswer | undefined> => {
      if (!isLatest(attempt)) return undefined;
      const { meetingId } = attempt;
      attemptNow.delete(meetingId);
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

export type ToldKin = "all-told" | "some-untold";

export type NotesOnThisPhone = Omit<RecordingNotes, "thrownAway" | "tellKin"> & {
  readonly thrownAway: (attempt: RecordingAttempt) => ReturnType<RecordingNotes["thrownAway"]>;
  readonly tellKin: () => Promise<ToldKin>;
};

export const settleNote = async (
  notes: Pick<NotesOnThisPhone, "nothingToTell" | "thrownAway">,
  attempt: RecordingAttempt,
  fate: Exclude<RecordingFate, "held">,
): Promise<void> => {
  await (fate === "thrown-away" ? notes.thrownAway(attempt) : notes.nothingToTell(attempt));
};
