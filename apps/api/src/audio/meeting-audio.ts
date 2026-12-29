import { HouseholdId, type MeetingId } from "@lovekeep/shared";

export const SLOT_CEILING_MS = 60 * 60_000;

export type MeetingSlot = {
  readonly meetingId: MeetingId;
  readonly slotNumber: number;
};

export type HeldAudio = MeetingSlot & { readonly isKept: boolean };

export type HouseholdAudio = {
  readonly audio: readonly HeldAudio[];
  readonly unreadable: number;
  readonly holdsKeptAudio: boolean;
  readonly lastWrittenAt: Date;
};

export const containerNamesStartWith = (prefix: string) => `${prefix}-`;

export const containerNameOf = (prefix: string, householdId: HouseholdId) => `${containerNamesStartWith(prefix)}${householdId}`;

export const householdIdIn = (prefix: string, containerName: string): HouseholdId | undefined => {
  const start = containerNamesStartWith(prefix);
  return containerName.startsWith(start) ? HouseholdId.safeParse(containerName.slice(start.length)).data : undefined;
};

const isFitSlotExpiry = (expiresAt: Date, now: Date) =>
  expiresAt.getTime() > now.getTime() && expiresAt.getTime() - now.getTime() <= SLOT_CEILING_MS;

export const assertFitSlotExpiry = (expiresAt: Date, now: Date) => {
  if (!isFitSlotExpiry(expiresAt, now)) throw new Error("A slot expires at a time still to come, within the ceiling");
};
