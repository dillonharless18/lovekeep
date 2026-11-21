import type { Reminder } from "./core";
import type { RemindersRepository } from "./ports";

const soonestFirst = (reminders: readonly Reminder[]) =>
  reminders.toSorted((a, b) => a.dueAt.getTime() - b.dueAt.getTime());

export const makeFakeRemindersRepository = (): RemindersRepository => {
  let reminders: readonly Reminder[] = [];
  const without = (isGone: (held: Reminder) => boolean) => {
    reminders = reminders.filter((held) => !isGone(held));
  };

  return {
    save: async (reminder) => {
      without((held) => held.householdId === reminder.householdId && held.key === reminder.key);
      reminders = [...reminders, reminder];
    },
    cancel: async (householdId, key) => {
      without((held) => held.householdId === householdId && held.key === key);
    },
    pending: async () => soonestFirst(reminders),
    take: async (ids) => {
      const taken = reminders.filter((held) => ids.includes(held.id));
      without((held) => ids.includes(held.id));
      return soonestFirst(taken);
    },
    allFor: async (householdId) =>
      soonestFirst(reminders.filter((held) => held.householdId === householdId)),
    deleteFor: async (householdId) => {
      without((held) => held.householdId === householdId);
    },
  };
};
