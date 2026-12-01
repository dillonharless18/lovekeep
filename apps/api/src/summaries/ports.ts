import type { HouseholdId, MeetingId, Result } from "@kin/shared";
import type { MeetingSummary } from "./core";

export type SummariesRepository = {
  readonly save: (summary: MeetingSummary) => Promise<Result<void, "household-gone">>;
  readonly find: (householdId: HouseholdId, meetingId: MeetingId) => Promise<MeetingSummary | undefined>;
  readonly allFor: (householdId: HouseholdId) => Promise<readonly MeetingSummary[]>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
