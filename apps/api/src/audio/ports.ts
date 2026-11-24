import type { HouseholdId, MeetingId } from "@kin/shared";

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

export type AudioStore = {
  readonly uploadSlotFor: (audio: MeetingAudio, expiresAt: Date) => Promise<UploadSlot>;
  readonly has: (audio: MeetingAudio) => Promise<boolean>;
  readonly get: (audio: MeetingAudio) => Promise<Uint8Array | undefined>;
  readonly delete: (audio: MeetingAudio) => Promise<void>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
