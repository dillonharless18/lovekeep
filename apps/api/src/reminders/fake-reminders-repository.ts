import { err, ok, type HouseholdId } from "@kin/shared";
import { soonestFirst, whollyReadable, type Reminder, type StoredReminder } from "./core";
import type { RemindersRepository } from "./ports";

const readOrThrow = (stored: StoredReminder): Reminder => {
  const reminder = whollyReadable(stored);
  if (!reminder) throw new Error(`Reminder unreadable: ${stored.id}`);
  return reminder;
};

export type UnreadablePart = "recipients" | "link";

const unreadable = (reminder: Reminder, part: UnreadablePart): StoredReminder =>
  part === "recipients"
    ? { ...reminder, memberIds: "unreadable" }
    : { ...reminder, notification: { ...reminder.notification, opens: "unreadable" } };

export const makeFakeRemindersRepository = () => {
  let reminders: readonly StoredReminder[] = [];
  let sent: readonly StoredReminder[] = [];
  const wasSent = (householdId: HouseholdId, key: string) =>
    sent.some((each) => each.householdId === householdId && each.key === key);
  let householdsGone: ReadonlySet<HouseholdId> = new Set();
  let nextPendingGate: Promise<unknown> | undefined;
  let nextSaveGate: Promise<unknown> | undefined;
  const without = (isGone: (held: StoredReminder) => boolean) => {
    reminders = reminders.filter((held) => !isGone(held));
  };

  const repository: RemindersRepository = {
    save: async (reminder) => {
      const gate = nextSaveGate;
      nextSaveGate = undefined;
      await gate;
      if (householdsGone.has(reminder.householdId)) return err("household-gone");
      if (wasSent(reminder.householdId, reminder.key)) return ok(undefined);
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
    deleteStartingWith: async (householdId, keyPrefix) => {
      const isUnder = (held: StoredReminder) => held.householdId === householdId && held.key.startsWith(keyPrefix);
      without(isUnder);
      sent = sent.filter((each) => !isUnder(each));
    },
    pendingStartingWith: async (householdId, keyPrefix) =>
      soonestFirst(
        reminders.filter((held) => held.householdId === householdId && held.key.startsWith(keyPrefix)),
      ).map(readOrThrow),
    pending: async (dueBy, limit) => {
      const gate = nextPendingGate;
      nextPendingGate = undefined;
      await gate;
      return soonestFirst(reminders.filter((held) => held.dueAt.getTime() <= dueBy.getTime())).slice(0, limit);
    },
    take: async (ids) => {
      const taken = reminders.filter((held) => ids.includes(held.id));
      without((held) => ids.includes(held.id));
      sent = [...sent, ...taken.filter((each) => each.sendsOnceUntil !== undefined)];
      return soonestFirst(taken);
    },
    giveUp: async (ids) => {
      without((held) => ids.includes(held.id));
    },
    allFor: async (householdId) =>
      soonestFirst(reminders.filter((held) => held.householdId === householdId)).map(readOrThrow),
    householdsHolding: async (key) =>
      new Set(reminders.filter((held) => held.key === key).map((held) => held.householdId)),
    forgetSent: async (until) => {
      sent = sent.filter((each) => (each.sendsOnceUntil?.getTime() ?? 0) > until.getTime());
    },
    deleteFor: async (householdId) => {
      without((held) => held.householdId === householdId);
      sent = sent.filter((each) => each.householdId !== householdId);
    },
  };

  return {
    ...repository,
    storeUnreadable: (reminder: Reminder, part: UnreadablePart) => {
      without((held) => held.householdId === reminder.householdId && held.key === reminder.key);
      reminders = [...reminders, unreadable(reminder, part)];
    },
    nextPendingWaitsFor: (gate: Promise<unknown>) => {
      nextPendingGate = gate;
    },
    keysHeldStartingWith: (householdId: HouseholdId, keyPrefix: string): readonly string[] =>
      [...reminders, ...sent]
        .filter((held) => held.householdId === householdId && held.key.startsWith(keyPrefix))
        .map((held) => held.key),
    nextSaveWaitsFor: (gate: Promise<unknown>) => {
      nextSaveGate = gate;
    },
    householdDeleted: (householdId: HouseholdId) => {
      householdsGone = new Set([...householdsGone, householdId]);
      without((held) => held.householdId === householdId);
      sent = sent.filter((each) => each.householdId !== householdId);
    },
  };
};
