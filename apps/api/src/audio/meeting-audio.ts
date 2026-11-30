import { HouseholdId } from "@kin/shared";

export const UPLOAD_SLOT_CEILING_MS = 60 * 60_000;

export type HouseholdHoldingAudio = {
  readonly householdId: HouseholdId;
  readonly holdsKeptAudio: boolean;
  readonly lastWrittenAt: Date;
};

export const containerNamesStartWith = (prefix: string) => `${prefix}-`;

export const containerNameOf = (prefix: string, householdId: HouseholdId) => `${containerNamesStartWith(prefix)}${householdId}`;

export const householdIdIn = (prefix: string, containerName: string): HouseholdId | undefined => {
  const start = containerNamesStartWith(prefix);
  return containerName.startsWith(start) ? HouseholdId.safeParse(containerName.slice(start.length)).data : undefined;
};

export const isUnfitSlotExpiry = (expiresAt: Date, now: Date) =>
  Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() - now.getTime() > UPLOAD_SLOT_CEILING_MS;
