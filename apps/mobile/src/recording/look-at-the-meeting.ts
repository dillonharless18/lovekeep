import type { MeetingId } from "@lovekeep/shared";
import type { Session } from "../session/SessionProvider";
import { notToEndInAgenda, notToEndInLook } from "./core";
import type { NotesOnThisPhone } from "./recording-notes";

export type NotToEndNotes = Pick<NotesOnThisPhone, "foundNotToEnd" | "hasUnsettledRecordingOf" | "sessionsEnded">;
export type LookAtTheMeeting = () => ReturnType<typeof lookAtTheMeeting>;

const remembering = async <T>(notes: NotToEndNotes, asking: Promise<T>, notToEndIn: (answer: T) => MeetingId | undefined): Promise<T> => {
  const sessionsEndedBefore = notes.sessionsEnded();
  const answer = await asking;
  const found = notToEndIn(answer);
  if (found && notes.sessionsEnded() === sessionsEndedBefore) notes.foundNotToEnd(found);
  return answer;
};

export const lookAtTheMeeting = (call: Session["call"], notes: NotToEndNotes, meetingId: MeetingId) => {
  const hadRecording = notes.hasUnsettledRecordingOf(meetingId);
  return remembering(notes, call((api, token) => api.getMeeting(token, meetingId)), (looked) => notToEndInLook(looked, { hadRecording }));
};

export const askForTheAgenda = (call: Session["call"], notes: NotToEndNotes) =>
  remembering(notes, call((api, token) => api.getAgenda(token)), notToEndInAgenda);
