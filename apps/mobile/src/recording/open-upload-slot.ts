import type { MeetingId, UploadSlotRequest } from "@lovekeep/shared";
import type { Session } from "../session/SessionProvider";
import { asksForASlotAgain, type SlotAnswer } from "./core";

export const openUploadSlot = async (
  call: Session["call"],
  meetingId: MeetingId,
  request: UploadSlotRequest,
  stillWanted: () => boolean,
): Promise<SlotAnswer> => {
  let following = request;
  for (let asked = 1; ; asked += 1) {
    const result = await call((api, token) => api.requestUploadSlot(token, meetingId, following));
    const answer = { result, isFollowUp: asked > 1 };
    if (!asksForASlotAgain(result, asked) || !stillWanted()) return answer;
    const meeting = await call((api, token) => api.getMeeting(token, meetingId));
    if (!meeting.ok) return { result: meeting, isFollowUp: true };
    if (!stillWanted()) return answer;
    following = { ...request, after: meeting.value.uploadSlotNumber };
  }
};
