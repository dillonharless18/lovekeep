import { err, ok, type HouseholdId, type TopicId } from "@lovekeep/shared";
import { isRevealed, isVisibleTo, seesEach, withWrite, type Topic } from "./core";
import type { TopicsRepository } from "./ports";

export const makeFakeTopicsRepository = (): TopicsRepository => {
  const inboxes = new Map<HouseholdId, ReadonlyMap<TopicId, Topic>>();

  const inboxOf = (householdId: HouseholdId) => inboxes.get(householdId) ?? new Map();

  const store = (householdId: HouseholdId, topic: Topic) => {
    inboxes.set(householdId, new Map(inboxOf(householdId)).set(topic.id, topic));
  };

  return {
    topicsOf: async (householdId) => [...inboxOf(householdId).values()],
    add: async (householdId, { topic, inboxHoldsAtMost }) => {
      if (inboxOf(householdId).size >= inboxHoldsAtMost) return err("topic-inbox-full");
      store(householdId, topic);
      return ok(undefined);
    },
    update: async (householdId, viewer, write) => {
      if (write.text === undefined && write.privateSince === undefined) return "matched";
      const topic = inboxOf(householdId).get(write.id);
      if (!topic || !isVisibleTo(topic, viewer)) return "missed";
      store(householdId, withWrite(topic, write));
      return "matched";
    },
    setPositions: async (householdId, viewer, { order, positions }) => {
      if (!seesEach([...inboxOf(householdId).values()], viewer, order)) return "missed";
      for (const { id, position } of positions) {
        const topic = inboxOf(householdId).get(id);
        if (topic) store(householdId, { ...topic, position });
      }
      return "matched";
    },
    remove: async (householdId, viewer, id) => {
      const topic = inboxOf(householdId).get(id);
      if (!topic || !isVisibleTo(topic, viewer)) return "missed";
      const inbox = new Map(inboxOf(householdId));
      inbox.delete(id);
      inboxes.set(householdId, inbox);
      return "matched";
    },
    removeUnrevealedOf: async (householdId, { member, revealedUpTo }) => {
      const kept = [...inboxOf(householdId).values()].filter(
        (topic) => topic.author !== member || isRevealed(topic, revealedUpTo),
      );
      inboxes.set(householdId, new Map(kept.map((topic) => [topic.id, topic])));
    },
    deleteHouseholdTopics: async (householdId) => {
      inboxes.delete(householdId);
    },
  };
};
