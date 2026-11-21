import type { HouseholdId, MeetingId, MemberId, ReminderId, TopicId } from "@kin/shared";

export type IdGenerator = {
  readonly newHouseholdId: () => HouseholdId;
  readonly newMemberId: () => MemberId;
  readonly newTopicId: () => TopicId;
  readonly newMeetingId: () => MeetingId;
  readonly newReminderId: () => ReminderId;
};
