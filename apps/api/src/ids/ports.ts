import type { HouseholdId, MeetingId, MemberId, TopicId } from "@kin/shared";

export type IdGenerator = {
  readonly newHouseholdId: () => HouseholdId;
  readonly newMemberId: () => MemberId;
  readonly newTopicId: () => TopicId;
  readonly newMeetingId: () => MeetingId;
};
