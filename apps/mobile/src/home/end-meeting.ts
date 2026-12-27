import type { MeetingId, MeetingView, Result } from "@lovekeep/shared";
import { slotNobodyRecordsInto, type RecordingOnThisPhone } from "../recording/stages";
import type { Session } from "../session/SessionProvider";
import { mayBeAnUnusedSlot, type EndMeetingError } from "./core";

export const endMeeting = async (
  call: Session["call"],
  meetingId: MeetingId,
  recordingOnThisPhone: () => RecordingOnThisPhone,
): Promise<Result<MeetingView, EndMeetingError>> => {
  const answer = await call((api, token) => api.endMeeting(token, meetingId));
  if (!mayBeAnUnusedSlot(answer)) return answer;
  const meeting = await call((api, token) => api.getMeeting(token, meetingId));
  const unusedSlotNumber = meeting.ok ? slotNobodyRecordsInto(meeting.value, recordingOnThisPhone()) : undefined;
  if (unusedSlotNumber === undefined) return answer;
  return call((api, token) => api.endMeeting(token, meetingId, { unusedSlotNumber }));
};
