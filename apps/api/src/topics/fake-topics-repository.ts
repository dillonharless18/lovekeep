import type { HouseholdId, TopicId } from "@kin/shared";
import type { Topic } from "./core";
import type { TopicsRepository } from "./ports";

// Follows the same rules as Postgres: each Household's Topics are apart, and a
// write reaches only a Topic of the Household it names.
export const makeFakeTopicsRepository = (): TopicsRepository => {
  const inboxes = new Map<HouseholdId, ReadonlyMap<TopicId, Topic>>();

  const inboxOf = (householdId: HouseholdId) => inboxes.get(householdId) ?? new Map();

  const change = (householdId: HouseholdId, id: TopicId, edit: (topic: Topic) => Topic) => {
    const inbox = inboxOf(householdId);
    const topic = inbox.get(id);
    if (topic) inboxes.set(householdId, new Map(inbox).set(id, edit(topic)));
  };

  return {
    topicsOf: async (householdId) => [...inboxOf(householdId).values()],
    add: async (householdId, topic) => {
      inboxes.set(householdId, new Map(inboxOf(householdId)).set(topic.id, topic));
    },
    update: async (householdId, { id, ...values }) => {
      change(householdId, id, (topic) => ({ ...topic, ...values }));
    },
    setPositions: async (householdId, positions) => {
      for (const { id, position } of positions) {
        change(householdId, id, (topic) => ({ ...topic, position }));
      }
    },
    remove: async (householdId, id) => {
      const inbox = new Map(inboxOf(householdId));
      inbox.delete(id);
      inboxes.set(householdId, inbox);
    },
    deleteHouseholdTopics: async (householdId) => {
      inboxes.delete(householdId);
    },
  };
};
