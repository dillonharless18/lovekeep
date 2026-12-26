import type { HouseholdId, MeetingId, MeetingStatus, Result } from "@kin/shared";
import type { Consent, ConsentedMeeting, Meeting, MeetingsPageQuery, ProcessingEnd, ProcessingLease } from "./core";

export type MeetingsRepository = {
  readonly inProgressFor: (householdId: HouseholdId) => Promise<Meeting | undefined>;
  readonly latestFor: (householdId: HouseholdId) => Promise<Meeting | undefined>;
  readonly latestConsentedFor: (householdId: HouseholdId) => Promise<ConsentedMeeting | undefined>;
  readonly find: (householdId: HouseholdId, meetingId: MeetingId) => Promise<Meeting | undefined>;
  readonly add: (meeting: Meeting) => Promise<Result<void, "meeting-in-progress">>;
  readonly addConsent: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    consent: Consent,
  ) => Promise<Result<void, "consent-already-recorded" | "meeting-not-in-progress">>;
  readonly openUploadSlot: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    until: Date,
  ) => Promise<Result<void, "meeting-not-in-progress">>;
  readonly end: (householdId: HouseholdId, meetingId: MeetingId, now: Date) => Promise<Result<void, "not-endable">>;
  readonly markUploaded: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    audioVersion: string,
    barredBy: readonly MeetingStatus[],
  ) => Promise<Result<void, "meeting-not-in-progress" | "no-entitlement">>;
  readonly startProcessing: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    lease: ProcessingLease,
  ) => Promise<Result<void, "not-awaiting-processing">>;
  readonly endProcessing: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    lease: ProcessingLease,
    end: ProcessingEnd,
  ) => Promise<Result<void, "not-processing">>;
  readonly retryProcessing: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    barredBy: readonly MeetingStatus[],
  ) => Promise<Result<void, "not-failed" | "no-entitlement">>;
  readonly stalledProcessing: (now: Date, limit: number) => Promise<readonly Meeting[]>;
  readonly countStartedSince: (householdId: HouseholdId, since: Date) => Promise<number>;
  readonly newestPageFor: (householdId: HouseholdId, query: MeetingsPageQuery) => Promise<readonly Meeting[]>;
  readonly allFor: (householdId: HouseholdId) => Promise<readonly Meeting[]>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
