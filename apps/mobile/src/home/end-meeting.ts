import type { MeetingId, MeetingView, Result } from "@lovekeep/shared";
import { slotNobodyRecordsInto, type RecordingOnThisPhone } from "../recording/stages";
import type { Session } from "../session/SessionProvider";
import type { EndMeetingError } from "./core";

export const endMeeting = async (
  call: Session["call"],
  meetingId: MeetingId,
  recordingOnThisPhone: () => RecordingOnThisPhone,
): Promise<Result<MeetingView, EndMeetingError>> => {
  const answer = await call((api, token) => api.endMeeting(token, meetingId));
  if (answer.ok || answer.error !== "recording-under-way") return answer;
  const meeting = await call((api, token) => api.getMeeting(token, meetingId));
  const uploadSlotNumber = meeting.ok ? slotNobodyRecordsInto(meeting.value, recordingOnThisPhone()) : undefined;
  if (uploadSlotNumber === undefined) return answer;
  return call((api, token) => api.endMeeting(token, meetingId, { uploadSlotNumber }));
};
