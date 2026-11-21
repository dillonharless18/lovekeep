import type { Result } from "@kin/shared";
import type { Clock } from "../clock/ports";
import type { Household } from "../households/core";
import type { HouseholdDataOwner } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import {
  deliveriesFor,
  dispatchReportOf,
  reminderFor,
  remindersDue,
  toRemindersExport,
  type DispatchReport,
  type ReminderRequest,
} from "./core";
import type { PushNotifier, RemindersRepository } from "./ports";

export const DUE_REMINDERS_PER_DISPATCH = 1_000;

export type RemindersDeps = {
  readonly remindersRepository: RemindersRepository;
  readonly pushNotifier: PushNotifier;
  readonly idGenerator: Pick<IdGenerator, "newReminderId">;
  readonly clock: Clock;
};

export const makeReminders = (deps: RemindersDeps) => {
  const { remindersRepository, pushNotifier, idGenerator, clock } = deps;

  return {
    schedule: async (
      household: Household,
      request: ReminderRequest,
    ): Promise<Result<void, "member-not-in-household" | "household-gone">> => {
      const reminder = reminderFor({ household, id: idGenerator.newReminderId(), request });
      if (!reminder.ok) return reminder;
      return remindersRepository.save(reminder.value);
    },

    cancel: (household: Household, key: string) => remindersRepository.cancel(household.id, key),

    dispatchDue: async (): Promise<DispatchReport> => {
      const now = clock.now();
      const dispatch = remindersDue(await remindersRepository.pending(now, DUE_REMINDERS_PER_DISPATCH), now);
      const expired = await remindersRepository.take(dispatch.expire.map((reminder) => reminder.id));
      const taken = await remindersRepository.take(dispatch.send.map((reminder) => reminder.id));
      const deliveries = await Promise.all(
        deliveriesFor(taken).map(({ memberId, notification }) => pushNotifier.send(memberId, notification)),
      );
      return dispatchReportOf(expired, deliveries);
    },

    householdData: {
      module: "reminders",
      deleteHouseholdData: (household) => remindersRepository.deleteFor(household.id),
      exportHouseholdData: async (household) =>
        toRemindersExport(await remindersRepository.allFor(household.id)),
    } satisfies HouseholdDataOwner,
  };
};

export type Reminders = ReturnType<typeof makeReminders>;
