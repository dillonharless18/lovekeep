import type { HouseholdId, MeetingId } from "@kin/shared";
import type { HouseholdHoldingAudio } from "./meeting-audio";

export type MeetingAudio = {
  readonly householdId: HouseholdId;
  readonly meetingId: MeetingId;
};

export type UploadSlot = {
  readonly url: string;
  readonly method: "PUT";
  readonly headers: Readonly<Record<string, string>>;
  readonly expiresAt: Date;
};

export type ReadSlot = {
  readonly url: string;
  readonly sizeBytes: number;
  readonly expiresAt: Date;
};

export type StoredAudio = {
  readonly sizeBytes: number;
  readonly version: string;
};

export type AudioStore = {
  readonly uploadSlotFor: (audio: MeetingAudio, expiresAt: Date) => Promise<UploadSlot>;
  readonly inspect: (audio: MeetingAudio) => Promise<StoredAudio | undefined>;
  readonly inspectKept: (audio: MeetingAudio) => Promise<StoredAudio | undefined>;
  readonly keep: (audio: MeetingAudio, version: string) => Promise<StoredAudio | undefined>;
  readonly get: (audio: MeetingAudio, version: string) => Promise<Uint8Array | undefined>;
  readonly readSlotFor: (audio: MeetingAudio, version: string, expiresAt: Date) => Promise<ReadSlot | undefined>;
  readonly clearUploads: (householdId: HouseholdId, keepingUploadsOf: readonly MeetingId[]) => Promise<void>;
  readonly deleteUpload: (audio: MeetingAudio, version: string) => Promise<void>;
  readonly deleteKept: (audio: MeetingAudio, version: string) => Promise<void>;
  readonly delete: (audio: MeetingAudio) => Promise<void>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
  readonly householdsHoldingAudio: () => Promise<readonly HouseholdHoldingAudio[]>;
};
