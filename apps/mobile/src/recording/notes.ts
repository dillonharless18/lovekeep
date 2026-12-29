import { MeetingId, RecordingDiscard, type MeetingView, type Result } from "@lovekeep/shared";
import { z } from "zod";
import type { DiscardRecordingError, GetMeetingError, HeldDiscard } from "./core";

const StoredNote = RecordingDiscard.extend({ meetingId: MeetingId });
export type RecordingNote = z.infer<typeof StoredNote>;

const parsedJson = (stored: string): unknown => {
  try {
    return JSON.parse(stored);
  } catch {
    return undefined;
  }
};

export const notesStoredAs = (stored: string | null): readonly RecordingNote[] => {
  const notes = z.array(StoredNote).safeParse(stored === null ? [] : parsedJson(stored));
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

export type StartAfterTelling = "may-start" | "lovekeep-unreachable";

const mayStillBeOpen = (loaded: Result<MeetingView, GetMeetingError>): boolean =>
  loaded.ok ? loaded.value.status === "in-progress" : tellsAgainAfter(loaded);

export const startAfterTelling = (
  untoldMeetings: readonly Result<MeetingView, GetMeetingError>[],
): StartAfterTelling => (untoldMeetings.some(mayStillBeOpen) ? "lovekeep-unreachable" : "may-start");

export type RecordingThrownAway = { readonly meetingId: MeetingId; readonly answer?: DiscardAnswer };

type NewsOfTheMeeting = "record.discarded" | "record.discardedOffline" | "record.discardedButOpen" | "record.lovekeepHadIt";

type DiscardRefusal = { readonly news: NewsOfTheMeeting; readonly lovekeepKeptTheMeetingOpen: boolean };

const DISCARD_REFUSALS = {
  unreachable: { news: "record.discardedOffline", lovekeepKeptTheMeetingOpen: false },
  "signed-out": { news: "record.discardedOffline", lovekeepKeptTheMeetingOpen: false },
  "upload-slot-changed": { news: "record.discardedButOpen", lovekeepKeptTheMeetingOpen: true },
  "consent-missing": { news: "record.discardedButOpen", lovekeepKeptTheMeetingOpen: true },
  "not-recording-member": { news: "record.discardedButOpen", lovekeepKeptTheMeetingOpen: true },
  "not-recording-phone": { news: "record.discardedButOpen", lovekeepKeptTheMeetingOpen: true },
  "meeting-not-in-progress": { news: "record.lovekeepHadIt", lovekeepKeptTheMeetingOpen: false },
  "meeting-not-found": { news: "record.discarded", lovekeepKeptTheMeetingOpen: false },
  "household-not-set-up": { news: "record.discarded", lovekeepKeptTheMeetingOpen: false },
} as const satisfies Record<DiscardRecordingError, DiscardRefusal>;

const lovekeepKeptMeetingOpenAfter = (answer: DiscardAnswer): boolean =>
  !answer.ok && DISCARD_REFUSALS[answer.error].lovekeepKeptTheMeetingOpen;

const newsOfTheMeetingAfter = (answer: DiscardAnswer | undefined): NewsOfTheMeeting => {
  if (!answer) return "record.discardedButOpen";
  return answer.ok ? "record.discarded" : DISCARD_REFUSALS[answer.error].news;
};

export type DiscardNews = NewsOfTheMeeting | "record.goneFromPhone";

const mayLeaveTheMeetingOpen = (answer: DiscardAnswer | undefined): boolean =>
  !answer || tellsAgainAfter(answer) || lovekeepKeptMeetingOpenAfter(answer);

export const discardNewsAfter = (answer: DiscardAnswer | undefined, discard: HeldDiscard): DiscardNews =>
  discard === "after-the-meeting" && mayLeaveTheMeetingOpen(answer) ? "record.goneFromPhone" : newsOfTheMeetingAfter(answer);

export const meetingsThrownAwayAfter = (
  current: readonly MeetingId[],
  { meetingId, answer }: RecordingThrownAway,
): readonly MeetingId[] => {
  const others = current.filter((id) => id !== meetingId);
  return answer && lovekeepKeptMeetingOpenAfter(answer) ? others : [...others, meetingId];
};
