import type { MeetingId, MeetingStatus } from "@kin/shared";

export type SubscriptionStatus = "active" | "inactive";

type MeetingProgress = { readonly id: MeetingId; readonly status: MeetingStatus };

const SPENDS_THE_FREE_MEETING: readonly MeetingStatus[] = ["uploaded", "processing", "summarized"];

export const mayProcessNewMeeting = (input: {
  readonly meeting: MeetingProgress;
  readonly householdMeetings: readonly MeetingProgress[];
  readonly subscription: SubscriptionStatus;
}): boolean =>
  input.subscription === "active" ||
  !input.householdMeetings.some(
    ({ id, status }) => id !== input.meeting.id && SPENDS_THE_FREE_MEETING.includes(status),
  );
