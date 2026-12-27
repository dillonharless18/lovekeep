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
import { randomUUID } from "node:crypto";
import type { IdGenerator } from "./ports";

export const makeCryptoIdGenerator = (): IdGenerator => ({
  newHouseholdId: () => HouseholdId.parse(randomUUID()),
  newMemberId: () => MemberId.parse(randomUUID()),
  newTopicId: () => TopicId.parse(randomUUID()),
  newMeetingId: () => MeetingId.parse(randomUUID()),
  newReminderId: () => ReminderId.parse(randomUUID()),
  newImportantDateId: () => ImportantDateId.parse(randomUUID()),
  newDecisionId: () => DecisionId.parse(randomUUID()),
  newActionItemId: () => ActionItemId.parse(randomUUID()),
  newMemoryId: () => MemoryId.parse(randomUUID()),
  newWaitingJoinId: () => WaitingJoinId.parse(randomUUID()),
});
