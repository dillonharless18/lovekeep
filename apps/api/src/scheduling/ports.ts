import type { HouseholdId, Result } from "@kin/shared";
import type { CalendarInvite, MeetingSchedule } from "./core";

export type MeetingSchedulesRepository = {
  readonly find: (householdId: HouseholdId) => Promise<MeetingSchedule | undefined>;
  readonly save: (schedule: MeetingSchedule) => Promise<void>;
  // Deletes even a row it can no longer read, so a Household can always be
  // deleted; it then hands back nothing to cancel.
  readonly deleteFor: (householdId: HouseholdId) => Promise<MeetingSchedule | undefined>;
};

export type CalendarInviteSender = {
  readonly send: (invite: CalendarInvite) => Promise<Result<void, "not-sent">>;
};
