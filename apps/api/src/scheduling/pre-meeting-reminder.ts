import {
  fillTemplate,
  formatLocalTime,
  MAX_OCCURRENCE_CHANGES,
  MINUTE_MS,
  translations,
  upcomingMeetings,
  type MeetingRecurrence,
} from "@kin/shared";
import type { Household } from "../households/core";
import type { ReminderRequest } from "../reminders/core";

export const PRE_MEETING_REMINDER_KEY = "pre-meeting";
export const PRE_MEETING_LEAD_MS = 30 * MINUTE_MS;

const MEETINGS_PAST_EVERY_SKIP = MAX_OCCURRENCE_CHANGES + 1;

export const preMeetingReminderFor = (
  household: Household,
  recurrence: MeetingRecurrence,
  now: Date,
): ReminderRequest => {
  const remindableFrom = new Date(now.getTime() + PRE_MEETING_LEAD_MS);
  const meeting = upcomingMeetings(recurrence, household.timeZone, remindableFrom, MEETINGS_PAST_EVERY_SKIP).find(
    ({ status, startsAt }) => status !== "skipped" && new Date(startsAt).getTime() > remindableFrom.getTime(),
  );
  if (!meeting) throw new Error("No Meeting to remind of past every skipped one");
  const strings = translations[household.language].notifications;
  return {
    key: PRE_MEETING_REMINDER_KEY,
    for: { kind: "household" },
    dueAt: new Date(new Date(meeting.startsAt).getTime() - PRE_MEETING_LEAD_MS),
    notification: {
      title: strings.preMeetingTitle,
      body: fillTemplate(strings.preMeetingBody, { time: formatLocalTime(meeting.time, household.language) }),
    },
  };
};
