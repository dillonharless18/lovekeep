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
    const slot = await call((api, token) => api.requestUploadSlot(token, meetingId, following));
    if (!asksForASlotAgain(slot, asked) || !stillWanted()) return slot;
    const meeting = await call((api, token) => api.getMeeting(token, meetingId));
    if (!meeting.ok || !stillWanted()) return meeting.ok ? slot : meeting;
    following = { ...request, after: meeting.value.uploadSlotNumber };
  }
};
