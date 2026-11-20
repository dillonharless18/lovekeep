import type { HouseholdId, TopicId } from "@kin/shared";
import type { Topic, TopicPosition, TopicWrite } from "./core";

// The Topic Inboxes of every Household. Each operation names the Household,
// and touches only Topics that belong to it.
export type TopicsRepository = {
  // Every Topic in the Household's inbox, Private Topics included, in no
  // particular order. The core decides what each Member sees, and in what order.
  readonly topicsOf: (householdId: HouseholdId) => Promise<readonly Topic[]>;
  readonly add: (householdId: HouseholdId, topic: Topic) => Promise<void>;
  // Writes only the values named, and only to a Topic of this Household.
  readonly update: (householdId: HouseholdId, write: TopicWrite) => Promise<void>;
  // Moves each named Topic of this Household to its position.
  readonly setPositions: (
    householdId: HouseholdId,
    positions: readonly TopicPosition[],
  ) => Promise<void>;
  // Removing a Topic that's already gone does nothing.
  readonly remove: (householdId: HouseholdId, id: TopicId) => Promise<void>;
  // Deletes every Topic of the Household, for real. Deleting again does
  // nothing, so a Household's deletion can be retried.
  readonly deleteHouseholdTopics: (householdId: HouseholdId) => Promise<void>;
};
