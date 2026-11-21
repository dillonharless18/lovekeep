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
import type { Household } from "../households/core";
import type { IdGenerator } from "../ids/ports";
import type { MeetingsRepository } from "../meetings/ports";
import type { Identity } from "../sessions/core";
import {
  addTopic,
  afterTopicEdited,
  afterTopicRemoved,
  afterTopicStored,
  editTopic,
  memberIdOf,
  removeTopic,
  reorderTopics,
  toTopicInbox,
  topicsExport,
  topicViewer,
} from "./core";
import type { TopicsRepository } from "./ports";

export type TopicsDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly topicsRepository: TopicsRepository;
  readonly meetingsRepository: Pick<MeetingsRepository, "inProgressFor">;
  readonly idGenerator: Pick<IdGenerator, "newTopicId">;
  readonly clock: Clock;
};

export const makeTopics = (deps: TopicsDeps) => {
  const viewerOf = async (household: Household, identity: Identity) => {
    const member = memberIdOf(household, identity);
    return member && topicViewer(member, await deps.meetingsRepository.inProgressFor(household.id));
  };

  const load = async (identity: Identity) => {
    const household = await deps.householdsRepository.findByIdentity(identity);
    if (!household) return undefined;
    const viewer = await viewerOf(household, identity);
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
        await viewerOf(household, viewer),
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
        author: loaded.viewer.member,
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
      const outcome = await deps.topicsRepository.update(
        loaded.household.id,
        loaded.viewer,
        edited.value.write,
      );
      return afterTopicEdited(outcome, edited.value.topic);
    },

    removeTopicFor: async (
      identity: Identity,
      id: TopicId,
    ): Promise<Result<void, TopicErrors["remove"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");

      const removed = removeTopic(loaded.topics, loaded.viewer, id);
      if (!removed.ok) return removed;
      const outcome = await deps.topicsRepository.remove(
        loaded.household.id,
        loaded.viewer,
        removed.value,
      );
      return afterTopicRemoved(outcome);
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

    householdData,
  };
};

export type Topics = ReturnType<typeof makeTopics>;
