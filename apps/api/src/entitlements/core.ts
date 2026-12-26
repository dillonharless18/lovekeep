import type { MeetingId, MeetingStatus } from "@lovekeep/shared";

export type SubscriptionStatus = "active" | "inactive";

type MeetingProgress = { readonly id: MeetingId; readonly status: MeetingStatus };

const SPENDS_THE_FREE_MEETING: readonly MeetingStatus[] = ["uploaded", "processing", "summarized"];

export const statusesBarringAnother = (subscription: SubscriptionStatus): readonly MeetingStatus[] =>
  subscription === "active" ? [] : SPENDS_THE_FREE_MEETING;

export const mayProcessNewMeeting = (input: {
  readonly meeting: MeetingProgress;
  readonly householdMeetings: readonly MeetingProgress[];
  readonly subscription: SubscriptionStatus;
}): boolean =>
  !input.householdMeetings.some(
    ({ id, status }) => id !== input.meeting.id && statusesBarringAnother(input.subscription).includes(status),
  );
