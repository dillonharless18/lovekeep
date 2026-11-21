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
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import {
  addImportantDate,
  afterImportantDateRemoved,
  afterImportantDateReplaced,
  afterImportantDateStored,
  editImportantDate,
  importantDatesExport,
  removeImportantDate,
  toImportantDateList,
} from "./core";
import type { ImportantDatesRepository } from "./ports";

export type ImportantDatesDeps = {
  readonly households: Pick<HouseholdsRepository, "findByIdentity">;
  readonly importantDatesRepository: ImportantDatesRepository;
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
      return afterImportantDateStored(stored, added.value.importantDate);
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
      return afterImportantDateReplaced(outcome, edited.value);
    },

    removeImportantDateFor: async (
      identity: Identity,
      id: ImportantDateId,
    ): Promise<Result<void, ImportantDateErrors["remove"]>> => {
      const loaded = await load(identity);
      if (!loaded) return err("household-not-set-up");

      const removed = removeImportantDate(loaded.importantDates, id);
      if (!removed.ok) return removed;
      return afterImportantDateRemoved(await repository.remove(loaded.household.id, removed.value));
    },

    householdData,
  };
};

export type ImportantDates = ReturnType<typeof makeImportantDates>;
