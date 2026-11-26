import type { HouseholdView } from "@kin/shared";
import type { KinApi } from "../api/ports";
import { householdToSave, topicsToSave, type OfflineHousehold } from "./core";

export const collectOfflineHousehold = async (
  api: KinApi,
  sessionToken: string,
  household: HouseholdView,
  now: Date,
): Promise<OfflineHousehold | "keep-existing" | "clear"> => {
  const [topics, dates, schedule] = await Promise.all([
    api.listTopics(sessionToken),
    api.listImportantDates(sessionToken),
    api.getMeetingSchedule(sessionToken),
  ]);
  if ([topics, dates, schedule].some((result) =>
    !result.ok && (result.error === "signed-out" || result.error === "household-not-set-up")
  )) return "clear";

  if (!topics.ok && !dates.ok && !schedule.ok && schedule.error !== "no-meeting-schedule") {
    return "keep-existing";
  }

  return {
    ...householdToSave(household, now),
    ...(topics.ok ? { topics: topicsToSave(household, topics.value) } : {}),
    ...(dates.ok ? { importantDates: dates.value } : {}),
    ...(schedule.ok ? { schedule: schedule.value } : schedule.error === "no-meeting-schedule" ? { schedule: null } : {}),
  };
};
