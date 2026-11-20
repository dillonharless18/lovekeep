import type { HouseholdId } from "@kin/shared";
import type { MeetingSchedule } from "./core";
import type { MeetingSchedulesRepository } from "./ports";

// One schedule per Household, in memory, as Postgres keeps them.
export const makeFakeMeetingSchedulesRepository = () => {
  const schedules = new Map<HouseholdId, MeetingSchedule>();
  // Set by simulateOutage: every call then fails the way an unreachable
  // database would.
  let outage: Error | undefined;
  const available = () => {
    if (outage) throw outage;
  };

  const repository: MeetingSchedulesRepository = {
    find: async (householdId) => {
      available();
      return schedules.get(householdId);
    },
    save: async (schedule) => {
      available();
      schedules.set(schedule.householdId, schedule);
    },
    deleteFor: async (householdId) => {
      available();
      schedules.delete(householdId);
    },
  };

  return {
    ...repository,
    // undefined ends the outage.
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
