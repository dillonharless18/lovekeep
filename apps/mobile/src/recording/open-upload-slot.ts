import type { MeetingId, Result, UploadSlotRequest, UploadSlotView } from "@lovekeep/shared";
import type { Session } from "../session/SessionProvider";
import { asksForASlotAgain, type RequestUploadSlotError } from "./core";

export const openUploadSlot = async (
  call: Session["call"],
  meetingId: MeetingId,
  request: UploadSlotRequest,
  stillWanted: () => boolean,
): Promise<Result<UploadSlotView, RequestUploadSlotError>> => {
  let following = request;
  for (let asked = 1; ; asked += 1) {
    const answer = await call((api, token) => api.requestUploadSlot(token, meetingId, following));
    if (!asksForASlotAgain(answer, asked) || !stillWanted()) return answer;
    const meeting = await call((api, token) => api.getMeeting(token, meetingId));
    if (!meeting.ok) return meeting;
    if (!stillWanted()) return answer;
    following = { ...request, after: meeting.value.uploadSlotNumber };
  }
};
