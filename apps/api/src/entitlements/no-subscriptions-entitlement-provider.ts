import type { EntitlementProvider } from "./ports";

export const noSubscriptionsEntitlementProvider: EntitlementProvider = {
  subscriptionStatusOf: async () => "inactive",
};
