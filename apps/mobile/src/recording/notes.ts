import { MeetingId, RecordingDiscard, type MeetingView, type Result } from "@kin/shared";
import { z } from "zod";
import type { DiscardRecordingError } from "./core";

export const RecordingNote = RecordingDiscard.extend({ meetingId: MeetingId });
export type RecordingNote = z.infer<typeof RecordingNote>;

const parsedJson = (stored: string): unknown => {
  try {
    return JSON.parse(stored);
  } catch {
    return undefined;
  }
};

export const notesStoredAs = (stored: string | null): readonly RecordingNote[] => {
  const notes = z.array(RecordingNote).safeParse(stored === null ? [] : parsedJson(stored));
  return notes.success ? notes.data : [];
};

export const withoutNotesOn = (notes: readonly RecordingNote[], meetingId: MeetingId): readonly RecordingNote[] =>
  notes.filter((note) => note.meetingId !== meetingId);

export const withNote = (notes: readonly RecordingNote[], note: RecordingNote): readonly RecordingNote[] => [
  ...withoutNotesOn(notes, note.meetingId),
  note,
];

export const withoutNote = (notes: readonly RecordingNote[], { meetingId, slotNumber }: RecordingNote): readonly RecordingNote[] =>
  notes.filter((note) => note.meetingId !== meetingId || note.slotNumber !== slotNumber);

export type DiscardAnswer = Result<MeetingView, DiscardRecordingError>;

export const tellsAgainAfter = (answer: DiscardAnswer): boolean =>
  !answer.ok && (answer.error === "unreachable" || answer.error === "signed-out");

export const kinHasTheRecording = (answer: DiscardAnswer | undefined): boolean =>
  answer !== undefined && !answer.ok && answer.error === "meeting-not-in-progress";
