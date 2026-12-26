import type { HouseholdId } from "@lovekeep/shared";
import type { SubscriptionStatus } from "./core";
import type { EntitlementProvider } from "./ports";

export const makeFakeEntitlementProvider = (options: { readonly unlisted?: SubscriptionStatus } = {}) => {
  const unlisted = options.unlisted ?? "inactive";
  let subscriptions: ReadonlyMap<HouseholdId, SubscriptionStatus> = new Map();
  const set = (householdId: HouseholdId, subscription: SubscriptionStatus) => {
    subscriptions = new Map([...subscriptions, [householdId, subscription]]);
  };

  const provider: EntitlementProvider = {
    subscriptionStatusOf: async (householdId) => subscriptions.get(householdId) ?? unlisted,
  };

  return {
    ...provider,
    subscribe: (householdId: HouseholdId) => set(householdId, "active"),
    lapse: (householdId: HouseholdId) => set(householdId, "inactive"),
  };
};
