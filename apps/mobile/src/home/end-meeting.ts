import type { MeetingId, MeetingView, Result } from "@lovekeep/shared";
import type { LookAtTheMeeting } from "../recording/look-at-the-meeting";
import { slotNobodyRecordsInto, type RecordingOnThisPhone } from "../recording/stages";
import type { Session } from "../session/SessionProvider";
import { mayBeAnUnusedSlot, type EndMeetingError } from "./core";

export const endMeeting = async (
  { call, look }: { readonly call: Session["call"]; readonly look: LookAtTheMeeting },
  meetingId: MeetingId,
  recordingOnThisPhone: () => RecordingOnThisPhone,
): Promise<Result<MeetingView, EndMeetingError>> => {
  const answer = await call((api, token) => api.endMeeting(token, meetingId));
  if (!mayBeAnUnusedSlot(answer)) return answer;
  const meeting = await look();
  const unusedSlotNumber = meeting.ok ? slotNobodyRecordsInto(meeting.value, recordingOnThisPhone()) : undefined;
  if (unusedSlotNumber === undefined) return answer;
  return call((api, token) => api.endMeeting(token, meetingId, { unusedSlotNumber }));
};
