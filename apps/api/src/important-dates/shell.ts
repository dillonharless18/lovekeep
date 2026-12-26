import {
  err,
  ok,
  type HouseholdId,
  type ImportantDateErrors,
  type ImportantDateId,
  type ImportantDateList,
  type ImportantDateView,
  type NewImportantDate,
  type Result,
} from "@lovekeep/shared";
import type { Clock } from "../clock/ports";
import type { Household } from "../households/core";
import type { HouseholdDataOwner, HouseholdsRepository, HouseholdTimeZoneFollower } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import { errorNameOf } from "../logging/error-name";
import type { Reminder, ReminderRequest } from "../reminders/core";
import type { Reminders } from "../reminders/shell";
import type { Identity } from "../sessions/core";
import {
  addImportantDate,
  afterImportantDateRemoved,
  afterImportantDateReplaced,
  afterImportantDateStored,
  editImportantDate,
  IMPORTANT_DATE_REMINDER_KEYS,
  importantDateReminderKeyPrefix,
  importantDateReminders,
  keepsScheduling,
  remindersFollowingZone,
  remindersToRedo,
  remindersToTopUp,
  topUpIsDue,
  importantDatesExport,
  removeImportantDate,
  toImportantDateList,
  type ImportantDate,
  type ImportantDateReminders,
} from "./core";
import type { ImportantDatesRepository } from "./ports";

export type ImportantDatesDeps = {
  readonly households: Pick<HouseholdsRepository, "findByIdentity" | "findById">;
  readonly importantDatesRepository: ImportantDatesRepository;
  readonly reminders: Pick<Reminders, "schedule" | "cancelStartingWith" | "deleteStartingWith" | "pendingStartingWith">;
  readonly idGenerator: Pick<IdGenerator, "newImportantDateId">;
  readonly clock: Clock;
};

export const makeImportantDates = (deps: ImportantDatesDeps) => {
  const repository = deps.importantDatesRepository;
  let lastToppedUpAt: Date | undefined;

  const load = async (identity: Identity) => {
    const household = await deps.households.findByIdentity(identity);
    if (!household) return undefined;
    return { household, importantDates: await repository.importantDatesOf(household.id) };
  };

  const replaceReminders = async (household: Household, reminders: ImportantDateReminders) => {
    await deps.reminders.cancelStartingWith(household, reminders.cancelStartingWith);
    for (const request of reminders.schedule) {
      if (!keepsScheduling(await deps.reminders.schedule(household, request))) return;
    }
  };

  const redoRemindersOfDatesChanged = async (household: Household, reminded: readonly ImportantDate[]) => {
    const redo = remindersToRedo(reminded, await repository.importantDatesOf(household.id));
    for (const keyPrefix of redo.cancelStartingWith) await deps.reminders.cancelStartingWith(household, keyPrefix);
    for (const stored of redo.replaceFrom) {
      await replaceReminders(household, importantDateReminders(stored, household, deps.clock.now()));
    }
  };

  const remind = async (household: Household, importantDate: ImportantDate) => {
    await replaceReminders(household, importantDateReminders(importantDate, household, deps.clock.now()));
    await redoRemindersOfDatesChanged(household, [importantDate]);
  };

  type PendingPlanner = (input: {
    readonly importantDates: readonly ImportantDate[];
    readonly pending: readonly Reminder[];
    readonly household: Household;
    readonly now: Date;
  }) => readonly ReminderRequest[];

  const schedulePlanned = async (household: Household, importantDates: readonly ImportantDate[], planned: PendingPlanner) => {
    const pending = await deps.reminders.pendingStartingWith(household, IMPORTANT_DATE_REMINDER_KEYS);
    for (const request of planned({ importantDates, pending, household, now: deps.clock.now() })) {
      if (!keepsScheduling(await deps.reminders.schedule(household, request))) return;
    }
  };

  const followZoneChangedThenRedo = async (household: Household, importantDates: readonly ImportantDate[]) => {
    let current = household;
    try {
      current = (await deps.households.findById(household.id)) ?? household;
      if (current.timeZone !== household.timeZone) {
        await schedulePlanned(current, importantDates, remindersFollowingZone);
      }
    } finally {
      await redoRemindersOfDatesChanged(current, importantDates);
    }
  };

  const scheduleThenRedo = async (household: Household, planned: PendingPlanner) => {
    const importantDates = await repository.importantDatesOf(household.id);
    try {
      await schedulePlanned(household, importantDates, planned);
    } finally {
      await followZoneChangedThenRedo(household, importantDates);
    }
  };

  const followTimeZone = (household: Household) => scheduleThenRedo(household, remindersFollowingZone);

  const topUpHouseholdReminders = async (householdId: HouseholdId) => {
    const household = await deps.households.findById(householdId);
    if (!household) {
      console.log(`ImportantDate reminders not topped up: household ${householdId} not found or not set up`);
      return;
    }
    await scheduleThenRedo(household, remindersToTopUp);
  };

  const topUpReminders = async (stopping?: AbortSignal) => {
    const now = deps.clock.now();
    if (!topUpIsDue(lastToppedUpAt, now)) return;
    const householdIds = await repository.householdsHoldingImportantDates();
    lastToppedUpAt = now;
    for (const householdId of householdIds) {
      if (stopping?.aborted) return;
      try {
        await topUpHouseholdReminders(householdId);
      } catch (error) {
        console.error(`ImportantDate reminders not topped up: household ${householdId}, ${errorNameOf(error)}`);
      }
    }
  };

  const householdData: HouseholdDataOwner = {
    module: "importantDates",
    deleteHouseholdData: (household) => repository.deleteHouseholdImportantDates(household.id),
    exportHouseholdData: async (household) =>
      importantDatesExport(await repository.importantDatesOf(household.id)),
  };

  return {
    listImportantDatesFor: async (
      identity: Identity,
    ): Promise<Result<ImportantDateList, ImportantDateErrors["list"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");
      return ok(toImportantDateList(loaded.importantDates));
    },

    addImportantDateFor: async (
      identity: Identity,
      importantDate: NewImportantDate,
    ): Promise<Result<ImportantDateView, ImportantDateErrors["add"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");

      const added = addImportantDate({
        importantDates: loaded.importantDates,
        id: deps.idGenerator.newImportantDateId(),
        now: deps.clock.now(),
        importantDate,
      });
      if (!added.ok) return added;
      const stored = await repository.add(loaded.household.id, added.value);
      const view = afterImportantDateStored(stored, added.value.importantDate);
      if (view.ok) await remind(loaded.household, added.value.importantDate);
      return view;
    },

    editImportantDateFor: async (
      identity: Identity,
      id: ImportantDateId,
      replacement: NewImportantDate,
    ): Promise<Result<ImportantDateView, ImportantDateErrors["edit"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");

      const edited = editImportantDate(loaded.importantDates, id, replacement);
      if (!edited.ok) return edited;
      const outcome = await repository.replace(loaded.household.id, edited.value);
      const view = afterImportantDateReplaced(outcome, edited.value);
      if (view.ok) await remind(loaded.household, edited.value);
      return view;
    },

    removeImportantDateFor: async (
      identity: Identity,
      id: ImportantDateId,
    ): Promise<Result<void, ImportantDateErrors["remove"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");

      const removed = removeImportantDate(loaded.importantDates, id);
      if (!removed.ok) return removed;
      const keyPrefix = importantDateReminderKeyPrefix(removed.value.id);
      await deps.reminders.deleteStartingWith(loaded.household, keyPrefix);
      const outcome = await repository.remove(loaded.household.id, removed.value.id);
      await deps.reminders.deleteStartingWith(loaded.household, keyPrefix);
      return afterImportantDateRemoved(outcome);
    },

    topUpReminders,
    householdData,
    timeZoneFollower: { module: "importantDates", followTimeZone } satisfies HouseholdTimeZoneFollower,
  };
};

export type ImportantDates = ReturnType<typeof makeImportantDates>;
