import type { HouseholdTimeZoneFollower } from "../households/ports";
import type { ImportantDates } from "../important-dates/shell";
import type { Scheduling } from "../scheduling/shell";

export type TimeZoneFollowingModules = {
  readonly scheduling: Scheduling;
  readonly importantDates: ImportantDates;
};

export const householdTimeZoneFollowers = (
  modules: TimeZoneFollowingModules,
): readonly HouseholdTimeZoneFollower[] => [
  modules.scheduling.timeZoneFollower,
  modules.importantDates.timeZoneFollower,
];
