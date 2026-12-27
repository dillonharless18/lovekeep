import type { HouseholdId, MeetingRecurrence, Result } from "@lovekeep/shared";
import type { Identity } from "../sessions/core";
import type { CalendarInvite, InviteReservation, MeetingSchedule } from "./core";

export type HouseholdRecurrence = {
  readonly householdId: HouseholdId;
  readonly recurrence: MeetingRecurrence;
};

export type MeetingSchedulesRepository = {
  readonly find: (householdId: HouseholdId) => Promise<MeetingSchedule | undefined>;
  readonly recurrences: () => Promise<readonly HouseholdRecurrence[]>;
  readonly save: (schedule: MeetingSchedule) => Promise<Result<void, "household-gone">>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<MeetingSchedule | undefined>;
};

export type CalendarInviteSender = {
  readonly send: (invite: CalendarInvite) => Promise<Result<void, "not-sent">>;
};

export type InviteSendLedger = {
  readonly reserve: (identity: Identity, reservation: InviteReservation) => Promise<boolean>;
};
