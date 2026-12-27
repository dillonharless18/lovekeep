import type {
  ActionItemId,
  DecisionId,
  HouseholdId,
  ImportantDateId,
  MeetingId,
  MemberId,
  MemoryId,
  ReminderId,
  TopicId,
  WaitingJoinId,
} from "@lovekeep/shared";

export type IdGenerator = {
  readonly newHouseholdId: () => HouseholdId;
  readonly newMemberId: () => MemberId;
  readonly newTopicId: () => TopicId;
  readonly newMeetingId: () => MeetingId;
  readonly newReminderId: () => ReminderId;
  readonly newImportantDateId: () => ImportantDateId;
  readonly newDecisionId: () => DecisionId;
  readonly newActionItemId: () => ActionItemId;
  readonly newMemoryId: () => MemoryId;
  readonly newWaitingJoinId: () => WaitingJoinId;
};
