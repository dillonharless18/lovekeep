import type { Result } from "@lovekeep/shared";
import type { Clock } from "../clock/ports";
import type { Household } from "../households/core";
import type { HouseholdDataOwner } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import {
  batchesOf,
  deliveriesFor,
  dispatchReportOf,
  householdReminderFor,
  reminderFor,
  remindersDue,
  remindersIncluding,
  remindersReadFrom,
  toRemindersExport,
  type DispatchReport,
  type HouseholdReminderRequest,
  type PushDelivery,
  type ReminderRequest,
} from "./core";
import type { PushNotifier, RemindersRepository } from "./ports";

export const DUE_REMINDERS_PER_DISPATCH = 1_000;
export const REMINDERS_AT_ONCE = 5;

export type ReminderScheduleDeps = {
  readonly remindersRepository: RemindersRepository;
  readonly idGenerator: Pick<IdGenerator, "newReminderId">;
};

export type RemindersDeps = ReminderScheduleDeps & {
  readonly pushNotifier: PushNotifier;
  readonly clock: Clock;
};

export const makeReminderSchedule = (deps: ReminderScheduleDeps) => {
  const { remindersRepository, idGenerator } = deps;

  return {
    schedule: async (
      household: Household,
      request: ReminderRequest,
    ): Promise<Result<void, "member-not-in-household" | "household-gone">> => {
      const reminder = reminderFor({ household, id: idGenerator.newReminderId(), request });
      if (!reminder.ok) return reminder;
      return remindersRepository.save(reminder.value);
    },

    scheduleForHousehold: (
      household: Household,
      request: HouseholdReminderRequest,
    ): Promise<Result<void, "household-gone">> =>
      remindersRepository.save(householdReminderFor({ household, id: idGenerator.newReminderId(), request })),

    heldFor: async (household: Household, key: string) =>
      (await remindersRepository.allFor(household.id)).find((reminder) => reminder.key === key),

    householdsHolding: (key: string) => remindersRepository.householdsHolding(key),

    cancel: (household: Household, key: string) => remindersRepository.cancel(household.id, key),

    cancelStartingWith: (household: Household, keyPrefix: string) =>
      remindersRepository.cancelStartingWith(household.id, keyPrefix),

    deleteStartingWith: (household: Household, keyPrefix: string) =>
      remindersRepository.deleteStartingWith(household.id, keyPrefix),

    pendingStartingWith: (household: Household, keyPrefix: string) =>
      remindersRepository.pendingStartingWith(household.id, keyPrefix),
  };
};

export type ReminderSchedule = ReturnType<typeof makeReminderSchedule>;

export const makeReminders = (deps: RemindersDeps) => {
  const { remindersRepository, pushNotifier, clock } = deps;

  return {
    ...makeReminderSchedule(deps),

    dispatchDue: async (stopping?: AbortSignal): Promise<DispatchReport> => {
      const now = clock.now();
      await remindersRepository.forgetSent(now);
      const pending = remindersReadFrom(await remindersRepository.pending(now, DUE_REMINDERS_PER_DISPATCH));
      await remindersRepository.giveUp(pending.givenUp);
      const dispatch = remindersDue(pending.readable, now);
      const expired = await remindersRepository.take(dispatch.expire.map((reminder) => reminder.id));
      let deliveries: readonly PushDelivery[] = [];
      let givenUp = pending.givenUp;
      for (const batch of batchesOf(dispatch.send, REMINDERS_AT_ONCE)) {
        if (stopping?.aborted) break;
        const taken = remindersReadFrom(await remindersRepository.take(batch.map((reminder) => reminder.id)));
        const sent = await Promise.all(
          deliveriesFor(taken.readable).map(({ memberId, notification }) => pushNotifier.send(memberId, notification)),
        );
        deliveries = [...deliveries, ...sent];
        givenUp = [...givenUp, ...taken.givenUp];
      }
      return dispatchReportOf(expired, deliveries, givenUp);
    },

    checkDeliveries: (stopping?: AbortSignal) => pushNotifier.checkDeliveries(stopping),

    householdData: {
      module: "reminders",
      deleteHouseholdData: (household) => remindersRepository.deleteFor(household.id),
      exportHouseholdData: async (household, viewer) =>
        toRemindersExport(remindersIncluding(await remindersRepository.allFor(household.id), household, viewer)),
    } satisfies HouseholdDataOwner,
  };
};

export type Reminders = ReturnType<typeof makeReminders>;
