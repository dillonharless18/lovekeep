import { err, ok, type HouseholdId, type ImportantDateId } from "@lovekeep/shared";
import type { ImportantDate } from "./core";
import type { ImportantDatesRepository } from "./ports";

export const makeFakeImportantDatesRepository = (): ImportantDatesRepository => {
  const households = new Map<HouseholdId, ReadonlyMap<ImportantDateId, ImportantDate>>();

  const datesOf = (householdId: HouseholdId) => households.get(householdId) ?? new Map();

  const store = (householdId: HouseholdId, importantDate: ImportantDate) => {
    households.set(householdId, new Map(datesOf(householdId)).set(importantDate.id, importantDate));
  };

  return {
    importantDatesOf: async (householdId) => [...datesOf(householdId).values()],
    add: async (householdId, { importantDate, householdHoldsAtMost }) => {
      if (datesOf(householdId).size >= householdHoldsAtMost) return err("too-many-important-dates");
      store(householdId, importantDate);
      return ok(undefined);
    },
    replace: async (householdId, importantDate) => {
      const existing = datesOf(householdId).get(importantDate.id);
      if (!existing) return "missed";
      store(householdId, { ...importantDate, addedAt: existing.addedAt });
      return "matched";
    },
    remove: async (householdId, id) => {
      if (!datesOf(householdId).has(id)) return "missed";
      const remaining = new Map(datesOf(householdId));
      remaining.delete(id);
      households.set(householdId, remaining);
      return "matched";
    },
    deleteHouseholdImportantDates: async (householdId) => {
      households.delete(householdId);
    },
    householdsHoldingImportantDates: async () =>
      [...households].filter(([, importantDates]) => importantDates.size > 0).map(([householdId]) => householdId),
  };
};
