import {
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
import type { IdGenerator } from "./ports";

export const makeFakeIdGenerator = (): IdGenerator => {
  let issued = 0;
  const next = () =>
    `00000000-0000-4000-8000-${String(++issued).padStart(12, "0")}`;

  return {
    newHouseholdId: () => HouseholdId.parse(next()),
    newMemberId: () => MemberId.parse(next()),
    newTopicId: () => TopicId.parse(next()),
    newMeetingId: () => MeetingId.parse(next()),
    newReminderId: () => ReminderId.parse(next()),
    newImportantDateId: () => ImportantDateId.parse(next()),
    newDecisionId: () => DecisionId.parse(next()),
    newActionItemId: () => ActionItemId.parse(next()),
    newMemoryId: () => MemoryId.parse(next()),
    newWaitingJoinId: () => WaitingJoinId.parse(next()),
  };
};
