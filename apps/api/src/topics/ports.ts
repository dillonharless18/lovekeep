import type { HouseholdId, MemberId, Result, TopicId } from "@kin/shared";
import type { Topic, TopicAddition, TopicPosition, TopicWrite, TopicWriteOutcome } from "./core";

export type TopicsRepository = {
  readonly topicsOf: (householdId: HouseholdId) => Promise<readonly Topic[]>;
  readonly add: (
    householdId: HouseholdId,
    addition: TopicAddition,
  ) => Promise<Result<void, "topic-inbox-full">>;
  readonly update: (
    householdId: HouseholdId,
    viewer: MemberId,
    write: TopicWrite,
  ) => Promise<TopicWriteOutcome>;
  readonly setPositions: (
    householdId: HouseholdId,
    positions: readonly TopicPosition[],
  ) => Promise<void>;
  readonly remove: (
    householdId: HouseholdId,
    viewer: MemberId,
    id: TopicId,
  ) => Promise<TopicWriteOutcome>;
  readonly deleteHouseholdTopics: (householdId: HouseholdId) => Promise<void>;
};
