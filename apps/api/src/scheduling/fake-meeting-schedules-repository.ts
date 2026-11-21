import type { HouseholdId } from "@kin/shared";
import type { MeetingSchedule } from "./core";
import type { MeetingSchedulesRepository } from "./ports";

export const makeFakeMeetingSchedulesRepository = () => {
  const schedules = new Map<HouseholdId, MeetingSchedule>();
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
      const deleted = schedules.get(householdId);
      schedules.delete(householdId);
      return deleted;
    },
  };

  return {
    ...repository,
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
