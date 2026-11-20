import type { HouseholdId, MemberId, TopicId } from "@kin/shared";

export type IdGenerator = {
  readonly newHouseholdId: () => HouseholdId;
  readonly newMemberId: () => MemberId;
  readonly newTopicId: () => TopicId;
};
