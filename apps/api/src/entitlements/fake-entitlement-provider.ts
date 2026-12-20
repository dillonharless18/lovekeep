import type { HouseholdId } from "@kin/shared";
import type { EntitlementProvider, Subscription } from "./ports";

export const makeFakeEntitlementProvider = (options: { readonly unlisted?: Subscription } = {}) => {
  const unlisted = options.unlisted ?? "inactive";
  let subscriptions: ReadonlyMap<HouseholdId, Subscription> = new Map();
  const set = (householdId: HouseholdId, subscription: Subscription) => {
    subscriptions = new Map([...subscriptions, [householdId, subscription]]);
  };

  const provider: EntitlementProvider = {
    subscriptionOf: async (householdId) => subscriptions.get(householdId) ?? unlisted,
  };

  return {
    ...provider,
    subscribe: (householdId: HouseholdId) => set(householdId, "active"),
    lapse: (householdId: HouseholdId) => set(householdId, "inactive"),
  };
};
