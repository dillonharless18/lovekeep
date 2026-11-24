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
  importantDateReminderKeys,
  importantDateReminders,
  importantDatesExport,
  removeImportantDate,
  toImportantDateList,
  type ImportantDate,
} from "./core";
import type { ImportantDatesRepository } from "./ports";

export type ImportantDatesDeps = {
  readonly households: Pick<HouseholdsRepository, "findByIdentity">;
  readonly importantDatesRepository: ImportantDatesRepository;
  readonly reminders: Pick<Reminders, "schedule" | "cancel">;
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

  const scheduleRemindersOf = async (household: Household, importantDate: ImportantDate) => {
    for (const request of importantDateReminders(importantDate, household, deps.clock.now())) {
      await deps.reminders.schedule(household, request);
    }
  };

  const cancelRemindersOf = async (household: Household, importantDate: ImportantDate) => {
    for (const key of importantDateReminderKeys(importantDate, household, deps.clock.now())) {
      await deps.reminders.cancel(household, key);
    }
  };

  const householdData: HouseholdDataOwner = {
    module: "importantDates",
    deleteHouseholdData: (household) => repository.deleteHouseholdImportantDates(household.id),
    exportHouseholdData: async (household) =>
      importantDatesExport(await repository.importantDatesOf(household.id)),
  };

  const timeZoneFollower: HouseholdTimeZoneFollower = {
    module: "importantDates",
    followTimeZone: async (household) => {
      for (const importantDate of await repository.importantDatesOf(household.id)) {
        await scheduleRemindersOf(household, importantDate);
      }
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
      if (view.ok) await scheduleRemindersOf(loaded.household, added.value.importantDate);
      return view;
    },

    editImportantDateFor: async (
      identity: Identity,
      id: ImportantDateId,
      replacement: NewImportantDate,
    ): Promise<Result<ImportantDateView, ImportantDateErrors["edit"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");

      const edit = editImportantDate(loaded.importantDates, id, replacement);
      if (!edit.ok) return edit;
      const outcome = await repository.replace(loaded.household.id, edit.value.edited);
      const view = afterImportantDateReplaced(outcome, edit.value.edited);
      if (view.ok) {
        await cancelRemindersOf(loaded.household, edit.value.previous);
        await scheduleRemindersOf(loaded.household, edit.value.edited);
      }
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
      await cancelRemindersOf(loaded.household, removed.value);
      return afterImportantDateRemoved(await repository.remove(loaded.household.id, removed.value.id));
    },

    householdData,
    timeZoneFollower,
  };
};

export type ImportantDates = ReturnType<typeof makeImportantDates>;
