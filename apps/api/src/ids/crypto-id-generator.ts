import { HouseholdId, MemberId, TopicId } from "@kin/shared";
import { randomUUID } from "node:crypto";
import type { IdGenerator } from "./ports";

export const makeCryptoIdGenerator = (): IdGenerator => ({
  newHouseholdId: () => HouseholdId.parse(randomUUID()),
  newMemberId: () => MemberId.parse(randomUUID()),
  newTopicId: () => TopicId.parse(randomUUID()),
});
