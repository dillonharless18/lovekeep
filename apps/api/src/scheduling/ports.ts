import type { HouseholdId, Result } from "@kin/shared";
import type { Identity } from "../sessions/core";
import type { CalendarInvite, InviteReservation, MeetingSchedule } from "./core";

export type MeetingSchedulesRepository = {
  readonly find: (householdId: HouseholdId) => Promise<MeetingSchedule | undefined>;
  readonly save: (schedule: MeetingSchedule) => Promise<Result<void, "household-gone">>;
  // Deletes even a row it can no longer read, so a Household can always be
  // deleted; it then hands back nothing to cancel.
  readonly deleteFor: (householdId: HouseholdId) => Promise<MeetingSchedule | undefined>;
};

export type CalendarInviteSender = {
  readonly send: (invite: CalendarInvite) => Promise<Result<void, "not-sent">>;
};

export type InviteSendLedger = {
  // One atomic step per identity: concurrent reservations can't both pass a
  // budget only one of them fits.
  readonly reserve: (identity: Identity, reservation: InviteReservation) => Promise<boolean>;
};
