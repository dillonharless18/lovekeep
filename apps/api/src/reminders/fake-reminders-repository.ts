import { err, ok, type HouseholdId } from "@kin/shared";
import { soonestFirst, type Reminder } from "./core";
import type { RemindersRepository } from "./ports";

export const makeFakeRemindersRepository = () => {
  let reminders: readonly Reminder[] = [];
  let householdsGone: ReadonlySet<HouseholdId> = new Set();
  const without = (isGone: (held: Reminder) => boolean) => {
    reminders = reminders.filter((held) => !isGone(held));
  };

  const repository: RemindersRepository = {
    save: async (reminder) => {
      if (householdsGone.has(reminder.householdId)) return err("household-gone");
      without((held) => held.householdId === reminder.householdId && held.key === reminder.key);
      reminders = [...reminders, reminder];
      return ok(undefined);
    },
    cancel: async (householdId, key) => {
      without((held) => held.householdId === householdId && held.key === key);
    },
    pending: async (dueBy, limit) =>
      soonestFirst(reminders.filter((held) => held.dueAt.getTime() <= dueBy.getTime())).slice(0, limit),
    take: async (ids) => {
      const taken = reminders.filter((held) => ids.includes(held.id));
      without((held) => ids.includes(held.id));
      return soonestFirst(taken);
    },
    allFor: async (householdId) => soonestFirst(reminders.filter((held) => held.householdId === householdId)),
    deleteFor: async (householdId) => {
      without((held) => held.householdId === householdId);
    },
  };

  return {
    ...repository,
    householdDeleted: (householdId: HouseholdId) => {
      householdsGone = new Set([...householdsGone, householdId]);
      without((held) => held.householdId === householdId);
    },
  };
};
