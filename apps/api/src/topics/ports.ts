import type { HouseholdId, Result, TopicId } from "@lovekeep/shared";
import type {
  Topic,
  TopicAddition,
  TopicPosition,
  TopicViewer,
  TopicWrite,
  TopicWriteOutcome,
} from "./core";

export type TopicsRepository = {
  readonly topicsOf: (householdId: HouseholdId) => Promise<readonly Topic[]>;
  readonly add: (
    householdId: HouseholdId,
    addition: TopicAddition,
  ) => Promise<Result<void, "topic-inbox-full">>;
  readonly update: (
    householdId: HouseholdId,
    viewer: TopicViewer,
    write: TopicWrite,
  ) => Promise<TopicWriteOutcome>;
  readonly setPositions: (
    householdId: HouseholdId,
    viewer: TopicViewer,
    order: readonly TopicId[],
    positions: readonly TopicPosition[],
  ) => Promise<TopicWriteOutcome>;
  readonly remove: (
    householdId: HouseholdId,
    viewer: TopicViewer,
    id: TopicId,
  ) => Promise<TopicWriteOutcome>;
  readonly deleteHouseholdTopics: (householdId: HouseholdId) => Promise<void>;
};
