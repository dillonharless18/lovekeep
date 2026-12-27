import type { HouseholdId, ImportantDateId, Result } from "@lovekeep/shared";
import type { ImportantDate, ImportantDateAddition, ImportantDateWriteOutcome } from "./core";

export type ImportantDatesRepository = {
  readonly importantDatesOf: (householdId: HouseholdId) => Promise<readonly ImportantDate[]>;
  readonly add: (
    householdId: HouseholdId,
    addition: ImportantDateAddition,
  ) => Promise<Result<void, "too-many-important-dates">>;
  readonly replace: (
    householdId: HouseholdId,
    importantDate: ImportantDate,
  ) => Promise<ImportantDateWriteOutcome>;
  readonly remove: (
    householdId: HouseholdId,
    id: ImportantDateId,
  ) => Promise<ImportantDateWriteOutcome>;
  readonly deleteHouseholdImportantDates: (householdId: HouseholdId) => Promise<void>;
  readonly householdsHoldingImportantDates: () => Promise<readonly HouseholdId[]>;
};
