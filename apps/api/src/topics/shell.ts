import {
  err,
  ok,
  type NewTopic,
  type Result,
  type TopicChanges,
  type TopicErrors,
  type TopicId,
  type TopicInbox,
  type TopicView,
} from "@kin/shared";
import type { Clock } from "../clock/ports";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import {
  addTopic,
  afterTopicStored,
  editTopic,
  memberIdOf,
  removeTopic,
  reorderTopics,
  toTopicInbox,
  toTopicView,
  topicsExport,
} from "./core";
import type { TopicsRepository } from "./ports";

export type TopicsDeps = {
  // Finds the signed-in person's Household, whose inbox every operation uses.
  readonly households: Pick<HouseholdsRepository, "findByIdentity">;
  readonly topicsRepository: TopicsRepository;
  readonly idGenerator: Pick<IdGenerator, "newTopicId">;
  readonly clock: Clock;
};

// Every operation works on the signed-in person's own Household's inbox,
// found through their identity, as the Member they are. No operation takes a
// Household id, so none can reach another Household's Topics.
export const makeTopics = (deps: TopicsDeps) => {
  // The Household, the viewer's Member in it, and its Topics.
  const load = async (identity: Identity) => {
    const household = await deps.households.findByIdentity(identity);
    if (!household) return undefined;
    const viewer = memberIdOf(household, identity);
    if (!viewer) throw new Error("A Household found by identity has that identity's Member");
    return {
      household,
      viewer,
      topics: await deps.topicsRepository.topicsOf(household.id),
    };
  };

  const householdData: HouseholdDataOwner = {
    module: "topics",
    deleteHouseholdData: (household) =>
      deps.topicsRepository.deleteHouseholdTopics(household.id),
    exportHouseholdData: async (household, viewer) =>
      topicsExport(
        await deps.topicsRepository.topicsOf(household.id),
        memberIdOf(household, viewer),
      ),
  };

  return {
    listTopicsFor: async (
      identity: Identity,
    ): Promise<Result<TopicInbox, TopicErrors["list"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");
      return ok(toTopicInbox(loaded.topics, loaded.viewer));
    },

    addTopicFor: async (
      identity: Identity,
      topic: NewTopic,
    ): Promise<Result<TopicView, TopicErrors["add"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");

      const added = addTopic({
        topics: loaded.topics,
        author: loaded.viewer,
        id: deps.idGenerator.newTopicId(),
        now: deps.clock.now(),
        topic,
      });
      if (!added.ok) return added;
      const stored = await deps.topicsRepository.add(loaded.household.id, added.value);
      return afterTopicStored(stored, added.value.topic);
    },

    editTopicFor: async (
      identity: Identity,
      id: TopicId,
      changes: TopicChanges,
    ): Promise<Result<TopicView, TopicErrors["edit"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");

      const edited = editTopic(loaded.topics, loaded.viewer, id, changes);
      if (!edited.ok) return edited;
      if (edited.value.write) {
        await deps.topicsRepository.update(loaded.household.id, loaded.viewer, edited.value.write);
      }
      return ok(toTopicView(edited.value.topic));
    },

    removeTopicFor: async (
      identity: Identity,
      id: TopicId,
    ): Promise<Result<void, TopicErrors["remove"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");

      const removed = removeTopic(loaded.topics, loaded.viewer, id);
      if (!removed.ok) return removed;
      await deps.topicsRepository.remove(loaded.household.id, loaded.viewer, removed.value);
      return ok(undefined);
    },

    reorderTopicsFor: async (
      identity: Identity,
      order: readonly TopicId[],
    ): Promise<Result<TopicInbox, TopicErrors["reorder"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");

      const reordered = reorderTopics(loaded.topics, loaded.viewer, order);
      if (!reordered.ok) return reordered;
      await deps.topicsRepository.setPositions(loaded.household.id, reordered.value.writes);
      return ok(toTopicInbox(reordered.value.inbox, loaded.viewer));
    },

    // Deleting a Household deletes its whole inbox. Its export holds the
    // Topics the Member who asked can see.
    householdData,
  };
};

export type Topics = ReturnType<typeof makeTopics>;
