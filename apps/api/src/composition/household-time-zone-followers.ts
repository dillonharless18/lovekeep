import type { HouseholdTimeZoneFollower } from "../households/ports";
import type { Scheduling } from "../scheduling/shell";

export type TimeZoneFollowingModules = {
  readonly scheduling: Scheduling;
};

export const householdTimeZoneFollowers = (
  modules: TimeZoneFollowingModules,
): readonly HouseholdTimeZoneFollower[] => [modules.scheduling.timeZoneFollower];
