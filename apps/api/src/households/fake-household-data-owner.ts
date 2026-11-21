import type { HouseholdId, JsonValue } from "@kin/shared";
import { sameIdentity, type Identity } from "../sessions/core";
import type { HouseholdDataOwner } from "./ports";

type Entry = {
  readonly value: JsonValue;
  // Only this Member sees it, as with a Private Topic.
  readonly privateTo?: Identity;
};

// A module that keeps a list of values per Household, some private to one
// Member, standing in for the data-owning modules still to come. Its export
// section is the list as the asking Member may see it. Tests store data, then
// read what's left.
export const makeFakeHouseholdDataOwner = (module: string) => {
  const data = new Map<HouseholdId, readonly Entry[]>();
  // Set by simulateOutage: deletion then fails the way an unreachable store
  // would, until the outage is cleared.
  let outage: Error | undefined;

  const owner: HouseholdDataOwner = {
    module,
    deleteHouseholdData: async (household) => {
      if (outage) throw outage;
      data.delete(household.id);
    },
    exportHouseholdData: async (household, viewer) =>
      (data.get(household.id) ?? [])
        .filter(({ privateTo }) => privateTo === undefined || sameIdentity(privateTo, viewer))
        .map(({ value }) => value),
  };

  return {
    ...owner,
    store: (householdId: HouseholdId, value: JsonValue, options: { privateTo?: Identity } = {}) => {
      data.set(householdId, [...(data.get(householdId) ?? []), { value, ...options }]);
    },
    // Every value kept for the Household, private or not.
    holds: (householdId: HouseholdId): readonly JsonValue[] | undefined =>
      data.get(householdId)?.map(({ value }) => value),
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
