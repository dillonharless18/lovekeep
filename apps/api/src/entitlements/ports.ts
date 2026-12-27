import type { HouseholdId } from "@lovekeep/shared";
import type { SubscriptionStatus } from "./core";

export type EntitlementProvider = {
  readonly subscriptionStatusOf: (householdId: HouseholdId) => Promise<SubscriptionStatus>;
};
