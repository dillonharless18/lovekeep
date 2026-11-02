import type { HouseholdId, JsonValue } from "@kin/shared";
import type { HouseholdDataOwner } from "./ports";

// A module that keeps one JSON value per Household, standing in for the
// data-owning modules still to come. Tests store data, then read what's left.
export const makeFakeHouseholdDataOwner = (module: string) => {
  const data = new Map<HouseholdId, JsonValue>();
  // Set by simulateOutage: deletion then fails the way an unreachable store
  // would, until the outage is cleared.
  let outage: Error | undefined;

  const owner: HouseholdDataOwner = {
    module,
    deleteHouseholdData: async (household) => {
      if (outage) throw outage;
      data.delete(household.id);
    },
    exportHouseholdData: async (household) => data.get(household.id) ?? null,
  };

  return {
    ...owner,
    store: (householdId: HouseholdId, value: JsonValue) => {
      data.set(householdId, value);
    },
    holds: (householdId: HouseholdId) => data.get(householdId),
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
