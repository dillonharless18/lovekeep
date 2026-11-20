import { err, ok, type HouseholdId, type MemberId, type TopicId } from "@kin/shared";
import type { Topic } from "./core";
import type { TopicsRepository } from "./ports";

// Follows the same rules as Postgres: each Household's Topics are apart, a
// write reaches only a Topic of the Household it names that the viewer can
// see, and the inbox's limit is checked as a Topic is stored.
export const makeFakeTopicsRepository = (): TopicsRepository => {
  const inboxes = new Map<HouseholdId, ReadonlyMap<TopicId, Topic>>();

  const inboxOf = (householdId: HouseholdId) => inboxes.get(householdId) ?? new Map();

  const visibleTo = (topic: Topic, viewer: MemberId) => !topic.private || topic.author === viewer;

  const change = (
    householdId: HouseholdId,
    id: TopicId,
    edit: (topic: Topic) => Topic | undefined,
  ) => {
    const inbox = new Map(inboxOf(householdId));
    const topic = inbox.get(id);
    if (!topic) return;
    const edited = edit(topic);
    if (edited) inbox.set(id, edited);
    else inbox.delete(id);
    inboxes.set(householdId, inbox);
  };

  return {
    topicsOf: async (householdId) => [...inboxOf(householdId).values()],
    // Nothing awaits between the count and the store, so racing adds can't
    // both pass the check.
    add: async (householdId, { topic, inboxHoldsAtMost }) => {
      const inbox = inboxOf(householdId);
      if (inbox.size >= inboxHoldsAtMost) return err("topic-inbox-full");
      inboxes.set(householdId, new Map(inbox).set(topic.id, topic));
      return ok(undefined);
    },
    update: async (householdId, viewer, { id, ...values }) => {
      change(householdId, id, (topic) =>
        visibleTo(topic, viewer) ? { ...topic, ...values } : topic,
      );
    },
    setPositions: async (householdId, positions) => {
      for (const { id, position } of positions) {
        change(householdId, id, (topic) => ({ ...topic, position }));
      }
    },
    remove: async (householdId, viewer, id) => {
      change(householdId, id, (topic) => (visibleTo(topic, viewer) ? undefined : topic));
    },
    deleteHouseholdTopics: async (householdId) => {
      inboxes.delete(householdId);
    },
  };
};
