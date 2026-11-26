import {
  DAY_MS,
  HouseholdId,
  ImportantDateList,
  Language,
  MeetingScheduleView,
  TimeZone,
  TopicInbox,
  type HouseholdView,
} from "@kin/shared";
import { z } from "zod";

export const offlineHouseholdSchema = z.object({
  householdId: HouseholdId,
  language: Language,
  timeZone: TimeZone,
  savedAt: z.iso.datetime(),
  topics: TopicInbox.optional(),
  importantDates: ImportantDateList.optional(),
  schedule: MeetingScheduleView.nullable().optional(),
});

export type OfflineHousehold = z.infer<typeof offlineHouseholdSchema>;

export const householdToSave = (household: HouseholdView, now: Date) => ({
  householdId: household.id,
  language: household.language,
  timeZone: household.timeZone,
  savedAt: now.toISOString(),
});

export const topicsToSave = (household: HouseholdView, { topics }: TopicInbox): TopicInbox => {
  const you = household.members.find((member) => member.you);
  return { topics: topics.filter((topic) => !topic.private && topic.author === you?.id) };
};

const OFFLINE_ACCESS_MS = 7 * DAY_MS;

export const availableOffline = (saved: OfflineHousehold | undefined, now: Date) => {
  if (!saved) return undefined;
  const age = now.getTime() - Date.parse(saved.savedAt);
  return age >= 0 && age < OFFLINE_ACCESS_MS ? saved : undefined;
};
