import type { HouseholdId, MeetingId } from "@lovekeep/shared";
import type { HouseholdAudio, MeetingSlot } from "./meeting-audio";

export type MeetingAudio = {
  readonly householdId: HouseholdId;
  readonly meetingId: MeetingId;
};

export type SlotAudio = MeetingAudio & MeetingSlot;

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
};

export type AudioStore = {
  readonly uploadSlotFor: (audio: SlotAudio, expiresAt: Date) => Promise<UploadSlot>;
  readonly inspect: (audio: SlotAudio) => Promise<StoredAudio | undefined>;
  readonly keep: (audio: SlotAudio) => Promise<StoredAudio | undefined>;
  readonly get: (audio: SlotAudio) => Promise<Uint8Array | undefined>;
  readonly readSlotFor: (audio: SlotAudio, expiresAt: Date) => Promise<ReadSlot | undefined>;
  readonly clearUploads: (householdId: HouseholdId, lastSlots: readonly MeetingSlot[]) => Promise<void>;
  readonly deleteEarlier: (audio: SlotAudio) => Promise<void>;
  readonly delete: (audio: MeetingAudio) => Promise<void>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
  readonly householdsHoldingAudio: () => Promise<readonly HouseholdId[]>;
  readonly audioHeldFor: (householdId: HouseholdId) => Promise<HouseholdAudio | undefined>;
};
