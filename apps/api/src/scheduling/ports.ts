import type { HouseholdId, Result } from "@kin/shared";
import type { CalendarInvite, MeetingSchedule } from "./core";

export type MeetingSchedulesRepository = {
  // The Household's Meeting Schedule, if it has one.
  readonly find: (householdId: HouseholdId) => Promise<MeetingSchedule | undefined>;
  // Stores the schedule, replacing the Household's one if it has one.
  readonly save: (schedule: MeetingSchedule) => Promise<void>;
  // Deletes the Household's schedule for real. Doing nothing when there's
  // none, so a deletion can be retried.
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};

// Sends a calendar invite to each of its recipients' email addresses. A
// request adds or updates the recurring event in their calendars; a cancel
// removes it. Calendars keep the invite with the highest sequence for a UID.
// An invite that couldn't go out is "not-sent"; the next change sends a
// fresh one.
export type CalendarInviteSender = {
  readonly send: (invite: CalendarInvite) => Promise<Result<void, "not-sent">>;
};
