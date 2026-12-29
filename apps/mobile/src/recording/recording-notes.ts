import type { MeetingId, MeetingView, Result } from "@lovekeep/shared";
import type { Session } from "../session/SessionProvider";
import { endAfterLook, type GetMeetingError, type Recording, type RecordingFate, type UploadEnd } from "./core";
import {
  startAfterTelling,
  tellsAgainAfter,
  withNote,
  withoutNote,
  withoutNotesOn,
  type DiscardAnswer,
  type RecordingNote,
  type RecordingThrownAway,
  type StartAfterTelling,
} from "./notes";
import type { RecordingNotesStore } from "./ports";
import { unreachableIfSlow } from "./unreachable-if-slow";

export type RecordingAttempt = RecordingNote;

export type UnsentRecording = {
  readonly attempt: RecordingAttempt;
  readonly recording: Recording;
  readonly slotToFollow: number;
};

export type KeptRecording = UnsentRecording & { readonly end: UploadEnd };

export const makeRecordingNotes = (store: RecordingNotesStore) => {
  let stored: Promise<readonly RecordingNote[]> | undefined;
  const attemptNow = new Map<MeetingId, RecordingAttempt>();
  const isLatest = (attempt: RecordingAttempt) => attemptNow.get(attempt.meetingId) === attempt;
  const beingTold = new Map<RecordingNote, Promise<DiscardAnswer>>();
  const listeners = new Set<(thrownAway: RecordingThrownAway) => void>();
  const announce = (thrownAway: RecordingThrownAway) => listeners.forEach((listener) => listener(thrownAway));

  let sessionsEnded = 0;
  const lastEnds = new WeakMap<RecordingAttempt, UploadEnd>();
  let kept: KeptRecording | undefined;
  const keptListeners = new Set<() => void>();
  const nowKept = (next: KeptRecording | undefined) => {
    if (kept === next) return;
    kept = next;
    keptListeners.forEach((listener) => listener());
  };
  const stopKeeping = (attempt: RecordingAttempt) => {
    if (kept?.attempt === attempt) nowKept(undefined);
  };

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

  const tellLovekeep = async (call: Session["call"]) => {
    const notes = await (stored ??= store.load());
    const thrownAway = notes.filter(({ meetingId }) => !attemptNow.has(meetingId));
    thrownAway.forEach(({ meetingId }) => announce({ meetingId }));
    return Promise.all(thrownAway.map(async (note) => ({ note, answer: await tellOnce(call, note) })));
  };

  const tellLovekeepBeforeStart = async (call: Session["call"]): Promise<StartAfterTelling> => {
    const untold = (await tellLovekeep(call)).filter(({ answer }) => tellsAgainAfter(answer));
    const untoldMeetings = untold.map(({ note: { meetingId } }) =>
      unreachableIfSlow(call((api, token) => api.getMeeting(token, meetingId))),
    );
    return startAfterTelling(await Promise.all(untoldMeetings));
  };

  return {
    attempt: (meetingId: MeetingId, slotNumber: number): RecordingAttempt => {
      const attempt = { meetingId, slotNumber };
      attemptNow.set(meetingId, attempt);
      return attempt;
    },
    isLatest,
    hasUnsettledRecordingOf: (meetingId: MeetingId) => attemptNow.has(meetingId),
    holding: async (attempt: RecordingAttempt) => {
      if (!isLatest(attempt)) return;
      await change((notes) => withNote(notes, attempt));
    },
    keep: (unsent: KeptRecording) => {
      if (!isLatest(unsent.attempt)) return;
      lastEnds.set(unsent.attempt, unsent.end);
      nowKept(unsent);
    },
    lastEndOf: (attempt: RecordingAttempt) => lastEnds.get(attempt),
    meetingLookedAt: (attempt: RecordingAttempt, looked: Result<MeetingView, GetMeetingError>) => {
      if (looked.ok && looked.value.id !== attempt.meetingId) return;
      const before = lastEnds.get(attempt);
      const end = before && endAfterLook(before, looked);
      if (!end || end === before) return;
      lastEnds.set(attempt, end);
      if (kept?.attempt === attempt) nowKept({ ...kept, end });
    },
    kept: () => kept,
    stopKeeping,
    onKeptChange: (listener: () => void) => {
      keptListeners.add(listener);
      return () => void keptListeners.delete(listener);
    },
    sessionsEnded: () => sessionsEnded,
    sessionEnded: () => {
      sessionsEnded += 1;
      if (!kept) return;
      attemptNow.delete(kept.attempt.meetingId);
      nowKept(undefined);
    },
    nothingToTell: async (attempt: RecordingAttempt) => {
      stopKeeping(attempt);
      if (!isLatest(attempt)) return;
      attemptNow.delete(attempt.meetingId);
      await change((notes) => withoutNotesOn(notes, attempt.meetingId));
    },
    thrownAway: async (call: Session["call"], attempt: RecordingAttempt): Promise<DiscardAnswer | undefined> => {
      stopKeeping(attempt);
      if (!isLatest(attempt)) return undefined;
      const { meetingId } = attempt;
      attemptNow.delete(meetingId);
      return (await tellLovekeep(call)).find(({ note }) => note.meetingId === meetingId)?.answer;
    },
    tellLovekeep,
    tellLovekeepBeforeStart,
    onRecordingThrownAway: (listener: (thrownAway: RecordingThrownAway) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
};

export type RecordingNotes = ReturnType<typeof makeRecordingNotes>;

export type NotesOnThisPhone = Omit<RecordingNotes, "thrownAway" | "tellLovekeep" | "tellLovekeepBeforeStart"> & {
  readonly thrownAway: (attempt: RecordingAttempt) => ReturnType<RecordingNotes["thrownAway"]>;
  readonly tellLovekeep: () => ReturnType<RecordingNotes["tellLovekeep"]>;
  readonly tellLovekeepBeforeStart: () => Promise<StartAfterTelling>;
};

export const settleNote = async (
  notes: Pick<NotesOnThisPhone, "nothingToTell" | "thrownAway">,
  attempt: RecordingAttempt,
  fate: Exclude<RecordingFate, "held">,
): Promise<void> => {
  await (fate === "thrown-away" ? notes.thrownAway(attempt) : notes.nothingToTell(attempt));
};
