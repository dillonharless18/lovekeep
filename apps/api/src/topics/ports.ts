import type { HouseholdId, MemberId, Result, TopicId } from "@kin/shared";
import type { Topic, TopicAddition, TopicPosition, TopicWrite } from "./core";

// The Topic Inboxes of every Household. Each operation names the Household,
// and touches only Topics that belong to it.
export type TopicsRepository = {
  // Every Topic in the Household's inbox, Private Topics included, in no
  // particular order. The core decides what each Member sees, and in what order.
  readonly topicsOf: (householdId: HouseholdId) => Promise<readonly Topic[]>;
  // Stores the Topic only while the Household's inbox holds fewer Topics than
  // the addition allows, checked as it stores, so two adds racing for the
  // last place can't both land.
  readonly add: (
    householdId: HouseholdId,
    addition: TopicAddition,
  ) => Promise<Result<void, "topic-inbox-full">>;
  // Writes only the values named, and only to a Topic of this Household that
  // `viewer` can still see: never another Member's Private Topic, even one
  // made private after the edit loaded it.
  readonly update: (householdId: HouseholdId, viewer: MemberId, write: TopicWrite) => Promise<void>;
  // Moves each named Topic of this Household to its position.
  readonly setPositions: (
    householdId: HouseholdId,
    positions: readonly TopicPosition[],
  ) => Promise<void>;
  // Removes the Topic only if `viewer` can still see it, as with update.
  // Removing a Topic that's already gone does nothing.
  readonly remove: (householdId: HouseholdId, viewer: MemberId, id: TopicId) => Promise<void>;
  // Deletes every Topic of the Household, for real. Deleting again does
  // nothing, so a Household's deletion can be retried.
  readonly deleteHouseholdTopics: (householdId: HouseholdId) => Promise<void>;
};
