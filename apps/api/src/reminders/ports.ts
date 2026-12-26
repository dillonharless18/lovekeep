import type { HouseholdId, MemberId, ReminderId, Result } from "@lovekeep/shared";
import type { PushDelivery, PushNotification, Reminder, StoredReminder } from "./core";

export type RemindersRepository = {
  readonly save: (reminder: Reminder) => Promise<Result<void, "household-gone">>;
  readonly cancel: (householdId: HouseholdId, key: string) => Promise<void>;
  readonly cancelStartingWith: (householdId: HouseholdId, keyPrefix: string) => Promise<void>;
  readonly deleteStartingWith: (householdId: HouseholdId, keyPrefix: string) => Promise<void>;
  readonly pendingStartingWith: (householdId: HouseholdId, keyPrefix: string) => Promise<readonly Reminder[]>;
  readonly pending: (dueBy: Date, limit: number) => Promise<readonly StoredReminder[]>;
  readonly take: (ids: readonly ReminderId[]) => Promise<readonly StoredReminder[]>;
  readonly giveUp: (ids: readonly ReminderId[]) => Promise<void>;
  readonly allFor: (householdId: HouseholdId) => Promise<readonly Reminder[]>;
  readonly householdsHolding: (key: string) => Promise<ReadonlySet<HouseholdId>>;
  readonly forgetSent: (until: Date) => Promise<void>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};

export type PushNotifier = {
  readonly send: (memberId: MemberId, notification: PushNotification) => Promise<PushDelivery>;
  readonly checkDeliveries: (stopping?: AbortSignal) => Promise<void>;
};
