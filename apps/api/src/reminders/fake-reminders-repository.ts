import { err, ok, type HouseholdId } from "@kin/shared";
import { soonestFirst, type Reminder } from "./core";
import type { RemindersRepository } from "./ports";

export const makeFakeRemindersRepository = () => {
  let reminders: readonly Reminder[] = [];
  let householdsGone: ReadonlySet<HouseholdId> = new Set();
  let nextPendingGate: Promise<unknown> | undefined;
  let nextSaveGate: Promise<unknown> | undefined;
  const without = (isGone: (held: Reminder) => boolean) => {
    reminders = reminders.filter((held) => !isGone(held));
  };

  const repository: RemindersRepository = {
    save: async (reminder) => {
      const gate = nextSaveGate;
      nextSaveGate = undefined;
      await gate;
      if (householdsGone.has(reminder.householdId)) return err("household-gone");
      without((held) => held.householdId === reminder.householdId && held.key === reminder.key);
      reminders = [...reminders, reminder];
      return ok(undefined);
    },
    cancel: async (householdId, key) => {
      without((held) => held.householdId === householdId && held.key === key);
    },
    cancelStartingWith: async (householdId, keyPrefix) => {
      without((held) => held.householdId === householdId && held.key.startsWith(keyPrefix));
    },
    pendingStartingWith: async (householdId, keyPrefix) =>
      soonestFirst(reminders.filter((held) => held.householdId === householdId && held.key.startsWith(keyPrefix))),
    pending: async (dueBy, limit) => {
      const gate = nextPendingGate;
      nextPendingGate = undefined;
      await gate;
      return soonestFirst(reminders.filter((held) => held.dueAt.getTime() <= dueBy.getTime())).slice(0, limit);
    },
    take: async (ids) => {
      const taken = reminders.filter((held) => ids.includes(held.id));
      without((held) => ids.includes(held.id));
      return soonestFirst(taken);
    },
    allFor: async (householdId) => soonestFirst(reminders.filter((held) => held.householdId === householdId)),
    householdsHolding: async (key) =>
      new Set(reminders.filter((held) => held.key === key).map((held) => held.householdId)),
    deleteFor: async (householdId) => {
      without((held) => held.householdId === householdId);
    },
  };

  return {
    ...repository,
    nextPendingWaitsFor: (gate: Promise<unknown>) => {
      nextPendingGate = gate;
    },
    nextSaveWaitsFor: (gate: Promise<unknown>) => {
      nextSaveGate = gate;
    },
    householdDeleted: (householdId: HouseholdId) => {
      householdsGone = new Set([...householdsGone, householdId]);
      without((held) => held.householdId === householdId);
    },
  };
};
