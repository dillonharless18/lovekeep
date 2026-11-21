import type { HouseholdId, Result } from "@kin/shared";
import type { Meeting } from "./core";

export type MeetingsRepository = {
  readonly inProgressFor: (householdId: HouseholdId) => Promise<Meeting | undefined>;
  readonly add: (meeting: Meeting) => Promise<Result<void, "meeting-in-progress">>;
  readonly allFor: (householdId: HouseholdId) => Promise<readonly Meeting[]>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
