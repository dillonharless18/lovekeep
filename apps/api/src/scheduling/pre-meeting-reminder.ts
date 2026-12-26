import {
  fillTemplate,
  type HouseholdId,
  formatLocalTime,
  MAX_OCCURRENCE_CHANGES,
  MINUTE_MS,
  translations,
  upcomingMeetings,
  type MeetingRecurrence,
} from "@lovekeep/shared";
import { isDeepStrictEqual } from "node:util";
import type { Household } from "../households/core";
import type { HouseholdReminderRequest, Reminder } from "../reminders/core";

export const PRE_MEETING_REMINDER_KEY = "pre-meeting";
export const PRE_MEETING_LEAD_MS = 30 * MINUTE_MS;

const MEETINGS_PAST_ONE_UNDER_WAY_AND_EVERY_SKIP = MAX_OCCURRENCE_CHANGES + 2;

export const withoutPreMeetingReminder = <T extends { readonly householdId: HouseholdId }>(
  recurrences: readonly T[],
  holdingOne: ReadonlySet<HouseholdId>,
): readonly T[] => recurrences.filter(({ householdId }) => !holdingOne.has(householdId));

export type PreMeetingReminderPlan =
  | { readonly kind: "keep" }
  | { readonly kind: "schedule"; readonly request: HouseholdReminderRequest }
  | { readonly kind: "cancel" };

const nextReminderFor = (
  household: Household,
  recurrence: MeetingRecurrence,
  now: Date,
): HouseholdReminderRequest | undefined => {
  const remindableFrom = new Date(now.getTime() + PRE_MEETING_LEAD_MS);
  const meeting = upcomingMeetings(
    recurrence,
    household.timeZone,
    remindableFrom,
    MEETINGS_PAST_ONE_UNDER_WAY_AND_EVERY_SKIP,
  ).find(({ status, startsAt }) => status !== "skipped" && new Date(startsAt).getTime() > remindableFrom.getTime());
  if (!meeting) return undefined;
  const strings = translations[household.language].notifications;
  return {
    key: PRE_MEETING_REMINDER_KEY,
    dueAt: new Date(new Date(meeting.startsAt).getTime() - PRE_MEETING_LEAD_MS),
    notification: {
      title: strings.preMeetingTitle,
      body: fillTemplate(strings.preMeetingBody, { time: formatLocalTime(meeting.time, household.language) }),
    },
  };
};

const isHeldAlready = (held: Reminder, request: HouseholdReminderRequest) =>
  held.dueAt.getTime() === request.dueAt.getTime() && isDeepStrictEqual(held.notification, request.notification);

export const preMeetingReminderFor = (input: {
  readonly household: Household;
  readonly recurrence: MeetingRecurrence;
  readonly held?: Reminder;
  readonly now: Date;
}): PreMeetingReminderPlan => {
  const { household, recurrence, held, now } = input;
  if (held && held.dueAt.getTime() <= now.getTime()) return { kind: "keep" };
  const request = nextReminderFor(household, recurrence, now);
  if (!request) return held ? { kind: "cancel" } : { kind: "keep" };
  if (held && isHeldAlready(held, request)) return { kind: "keep" };
  return { kind: "schedule", request };
};
