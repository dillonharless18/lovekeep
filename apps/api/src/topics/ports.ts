import type { HouseholdId, Result, TopicId } from "@lovekeep/shared";
import type {
  Topic,
  TopicAddition,
  TopicReorderWrite,
  TopicViewer,
  TopicWrite,
  TopicWriteOutcome,
} from "./core";

export type TopicsRepository = {
  readonly topicsOf: (householdId: HouseholdId) => Promise<readonly Topic[]>;
  readonly add: (
    householdId: HouseholdId,
    addition: TopicAddition,
  ) => Promise<Result<void, "topic-inbox-full" | "member-link-changed">>;
  readonly update: (
    householdId: HouseholdId,
    viewer: TopicViewer,
    write: TopicWrite,
  ) => Promise<TopicWriteOutcome>;
  readonly setPositions: (
    householdId: HouseholdId,
    viewer: TopicViewer,
    write: TopicReorderWrite,
  ) => Promise<TopicWriteOutcome>;
  readonly remove: (
    householdId: HouseholdId,
    viewer: TopicViewer,
    id: TopicId,
  ) => Promise<TopicWriteOutcome>;
  readonly removeUnrevealedOf: (householdId: HouseholdId, author: TopicViewer) => Promise<void>;
  readonly deleteHouseholdTopics: (householdId: HouseholdId) => Promise<void>;
};
