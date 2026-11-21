import type { HouseholdId, MeetingId, Result } from "@kin/shared";
import type { Consent, Meeting } from "./core";

export type MeetingsRepository = {
  readonly inProgressFor: (householdId: HouseholdId) => Promise<Meeting | undefined>;
  readonly find: (householdId: HouseholdId, meetingId: MeetingId) => Promise<Meeting | undefined>;
  readonly add: (meeting: Meeting) => Promise<Result<void, "meeting-in-progress">>;
  readonly addConsent: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    consent: Consent,
  ) => Promise<Result<void, "consent-already-recorded">>;
  readonly allFor: (householdId: HouseholdId) => Promise<readonly Meeting[]>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
