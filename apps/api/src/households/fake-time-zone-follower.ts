import type { HouseholdId, TimeZone } from "@lovekeep/shared";
import type { HouseholdTimeZoneFollower } from "./ports";

export const makeFakeTimeZoneFollower = (module: string) => {
  const followed = new Map<HouseholdId, TimeZone>();
  let outage: Error | undefined;

  const follower: HouseholdTimeZoneFollower = {
    module,
    followTimeZone: async (household) => {
      if (outage) throw outage;
      followed.set(household.id, household.timeZone);
    },
  };

  return {
    ...follower,
    zoneFollowedFor: (householdId: HouseholdId): TimeZone | undefined => followed.get(householdId),
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
