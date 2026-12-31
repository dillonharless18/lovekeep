import type { HouseholdId, MeetingId, MeetingStatus, PhoneId, Result } from "@lovekeep/shared";
import type { Consent, Meeting, MeetingsPageQuery, ProcessingEnd, ProcessingLease, StartWindow, Reveal, UploadSlotChange } from "./core";

export type MeetingsRepository = {
  readonly inProgressFor: (householdId: HouseholdId) => Promise<Meeting | undefined>;
  readonly latestFor: (householdId: HouseholdId) => Promise<Meeting | undefined>;
  readonly latestRevealsFor: (householdId: HouseholdId) => Promise<readonly Reveal[]>;
  readonly find: (householdId: HouseholdId, meetingId: MeetingId) => Promise<Meeting | undefined>;
  readonly add: (meeting: Meeting) => Promise<Result<void, "meeting-in-progress">>;
  readonly addConsent: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    consent: Consent,
    startersPhoneId?: PhoneId,
  ) => Promise<Result<void, "consent-already-recorded" | "meeting-not-in-progress">>;
  readonly addReveal: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    reveal: Reveal,
  ) => Promise<Result<void, "meeting-not-in-progress">>;
  readonly changeUploadSlot: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    change: UploadSlotChange,
  ) => Promise<Result<void, "upload-slot-changed">>;
  readonly discardRecording: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    heldNumber: number,
  ) => Promise<Result<void, "upload-slot-changed">>;
  readonly end: (householdId: HouseholdId, meetingId: MeetingId, now: Date, unusedSlot?: number) => Promise<Result<void, "not-endable">>;
  readonly markUploaded: (
    householdId: HouseholdId,
    meetingId: MeetingId,
    slotNumber: number,
    barredBy: readonly MeetingStatus[],
  ) => Promise<Result<void, "meeting-not-in-progress" | "upload-slot-changed" | "no-entitlement">>;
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
  readonly countTowardsTheDailyLimit: (householdId: HouseholdId, window: StartWindow) => Promise<number>;
  readonly newestPageFor: (householdId: HouseholdId, query: MeetingsPageQuery) => Promise<readonly Meeting[]>;
  readonly allFor: (householdId: HouseholdId) => Promise<readonly Meeting[]>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
