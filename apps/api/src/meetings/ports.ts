import type { HouseholdId, Result } from "@kin/shared";
import type { Meeting } from "./core";

export type MeetingsRepository = {
  // The Household's Meeting in progress, if any.
  readonly inProgressFor: (householdId: HouseholdId) => Promise<Meeting | undefined>;
  // Stores a new Meeting, unless the Household already has one in progress,
  // which can happen when two phones start one at once.
  readonly add: (meeting: Meeting) => Promise<Result<void, "meeting-in-progress">>;
  // Every Meeting of the Household, oldest first.
  readonly allFor: (householdId: HouseholdId) => Promise<readonly Meeting[]>;
  // Deletes every Meeting of the Household for real. Doing nothing when
  // there are none, so a deletion can be retried.
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
