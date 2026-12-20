import type { MeetingId, MeetingStatus } from "@kin/shared";
import type { Subscription } from "./ports";

type MeetingProgress = { readonly id: MeetingId; readonly status: MeetingStatus };

const SPENDS_THE_FREE_MEETING: readonly MeetingStatus[] = ["uploaded", "processing", "summarized"];

export const mayProcessNewMeeting = (input: {
  readonly meeting: MeetingProgress;
  readonly householdMeetings: readonly MeetingProgress[];
  readonly subscription: Subscription;
}): boolean =>
  input.subscription === "active" ||
  !input.householdMeetings.some(
    ({ id, status }) => id !== input.meeting.id && SPENDS_THE_FREE_MEETING.includes(status),
  );
