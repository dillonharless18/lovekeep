import type { HouseholdId } from "@kin/shared";

export type Subscription = "active" | "inactive";

export type EntitlementProvider = {
  readonly subscriptionOf: (householdId: HouseholdId) => Promise<Subscription>;
};
