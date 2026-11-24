import {
  err,
  ok,
  type ImportantDateErrors,
  type ImportantDateId,
  type ImportantDateList,
  type ImportantDateView,
  type NewImportantDate,
  type Result,
} from "@kin/shared";
import type { Clock } from "../clock/ports";
import type { Household } from "../households/core";
import type { HouseholdDataOwner, HouseholdsRepository, HouseholdTimeZoneFollower } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import type { Reminders } from "../reminders/shell";
import type { Identity } from "../sessions/core";
import {
  addImportantDate,
  afterImportantDateRemoved,
  afterImportantDateReplaced,
  afterImportantDateStored,
  editImportantDate,
  importantDateReminders,
  importantDateRemindersAfterMove,
  keepsScheduling,
  remindersOfDatesGone,
  importantDatesExport,
  removeImportantDate,
  toImportantDateList,
  type ImportantDate,
  type ImportantDateReminders,
} from "./core";
import type { ImportantDatesRepository } from "./ports";

export type ImportantDatesDeps = {
  readonly households: Pick<HouseholdsRepository, "findByIdentity">;
  readonly importantDatesRepository: ImportantDatesRepository;
  readonly reminders: Pick<Reminders, "schedule" | "cancelStartingWith">;
  readonly idGenerator: Pick<IdGenerator, "newImportantDateId">;
  readonly clock: Clock;
};

export const makeImportantDates = (deps: ImportantDatesDeps) => {
  const repository = deps.importantDatesRepository;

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

  const dropRemindersOfDatesGone = async (household: Household, reminded: readonly ImportantDateId[]) => {
    const held = await repository.importantDatesOf(household.id);
    for (const keyPrefix of remindersOfDatesGone(held, reminded)) {
      await deps.reminders.cancelStartingWith(household, keyPrefix);
    }
  };

  const remind = async (household: Household, importantDate: ImportantDate) => {
    await replaceReminders(household, importantDateReminders(importantDate, household, deps.clock.now()));
    await dropRemindersOfDatesGone(household, [importantDate.id]);
  };

  const householdData: HouseholdDataOwner = {
    module: "importantDates",
    deleteHouseholdData: (household) => repository.deleteHouseholdImportantDates(household.id),
    exportHouseholdData: async (household) =>
      importantDatesExport(await repository.importantDatesOf(household.id)),
  };

  const timeZoneFollower: HouseholdTimeZoneFollower = {
    module: "importantDates",
    followTimeZone: async (household, _changedBy, previousTimeZone) => {
      const importantDates = await repository.importantDatesOf(household.id);
      const moved = importantDateRemindersAfterMove({
        importantDates,
        household,
        previousTimeZone,
        now: deps.clock.now(),
      });
      for (const reminders of moved) await replaceReminders(household, reminders);
      await dropRemindersOfDatesGone(
        household,
        importantDates.map(({ id }) => id),
      );
    },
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
      const keyPrefix = importantDateReminders(removed.value, loaded.household, deps.clock.now()).cancelStartingWith;
      await deps.reminders.cancelStartingWith(loaded.household, keyPrefix);
      const outcome = await repository.remove(loaded.household.id, removed.value.id);
      await deps.reminders.cancelStartingWith(loaded.household, keyPrefix);
      return afterImportantDateRemoved(outcome);
    },

    householdData,
    timeZoneFollower,
  };
};

export type ImportantDates = ReturnType<typeof makeImportantDates>;
