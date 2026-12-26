import type { HouseholdId, JsonValue } from "@lovekeep/shared";
import { sameIdentity, type Identity } from "../sessions/core";
import type { HouseholdDataOwner } from "./ports";

type Entry = {
  readonly value: JsonValue;
  readonly privateTo?: Identity;
};

export const makeFakeHouseholdDataOwner = (module: string) => {
  const data = new Map<HouseholdId, readonly Entry[]>();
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
    holds: (householdId: HouseholdId): readonly JsonValue[] | undefined =>
      data.get(householdId)?.map(({ value }) => value),
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
