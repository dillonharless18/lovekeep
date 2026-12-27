import type { HouseholdId, MeetingId, Result } from "@lovekeep/shared";
import type { ProcessingLease } from "../meetings/core";
import type { MeetingActionItems, MeetingSummary } from "./core";

export type SummariesRepository = {
  readonly save: (
    summary: MeetingSummary,
    lease: ProcessingLease,
  ) => Promise<Result<void, "household-gone" | "lease-lost">>;
  readonly find: (householdId: HouseholdId, meetingId: MeetingId) => Promise<MeetingSummary | undefined>;
  readonly allFor: (householdId: HouseholdId) => Promise<readonly MeetingSummary[]>;
  readonly actionItemsFor: (householdId: HouseholdId) => Promise<readonly MeetingActionItems[]>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
