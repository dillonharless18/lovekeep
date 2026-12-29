import type { MeetingId, Result, UploadSlotRequest, UploadSlotView } from "@lovekeep/shared";
import type { Session } from "../session/SessionProvider";
import { asksForASlotAgain, type RequestUploadSlotError } from "./core";
import type { LookAtTheMeeting } from "./look-at-the-meeting";

export const openUploadSlot = async (
  { call, look }: { readonly call: Session["call"]; readonly look: LookAtTheMeeting },
  meetingId: MeetingId,
  request: UploadSlotRequest,
  stillWanted: () => boolean,
): Promise<Result<UploadSlotView, RequestUploadSlotError>> => {
  let following = request;
  for (let asked = 1; ; asked += 1) {
    const answer = await call((api, token) => api.requestUploadSlot(token, meetingId, following));
    if (!asksForASlotAgain(answer, asked) || !stillWanted()) return answer;
    const meeting = await look();
    if (!meeting.ok) return meeting;
    if (!stillWanted()) return answer;
    following = { ...request, after: meeting.value.uploadSlotNumber };
  }
};
