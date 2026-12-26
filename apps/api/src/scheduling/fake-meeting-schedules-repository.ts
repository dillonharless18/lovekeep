import { err, ok, type HouseholdId } from "@lovekeep/shared";
import type { MeetingSchedule } from "./core";
import type { MeetingSchedulesRepository } from "./ports";

export const makeFakeMeetingSchedulesRepository = () => {
  const schedules = new Map<HouseholdId, MeetingSchedule>();
  const householdsGone = new Set<HouseholdId>();
  let outage: Error | undefined;
  const available = () => {
    if (outage) throw outage;
  };

  const repository: MeetingSchedulesRepository = {
    find: async (householdId) => {
      available();
      return schedules.get(householdId);
    },
    recurrences: async () => {
      available();
      return [...schedules.values()].map(({ householdId, recurrence }) => ({ householdId, recurrence }));
    },
    save: async (schedule) => {
      available();
      if (householdsGone.has(schedule.householdId)) return err("household-gone");
      schedules.set(schedule.householdId, schedule);
      return ok(undefined);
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
    householdDeleted: (householdId: HouseholdId) => {
      householdsGone.add(householdId);
      schedules.delete(householdId);
    },
    simulateOutage: (error: Error | undefined) => {
      outage = error;
    },
  };
};
