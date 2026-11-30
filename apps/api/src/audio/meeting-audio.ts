import { HouseholdId } from "@kin/shared";

export const UPLOAD_SLOT_CEILING_MS = 60 * 60_000;

export const containerNameOf = (prefix: string, householdId: HouseholdId) => `${prefix}-${householdId}`;

export const householdIdIn = (prefix: string, containerName: string): HouseholdId | undefined =>
  containerName.startsWith(`${prefix}-`)
    ? HouseholdId.safeParse(containerName.slice(prefix.length + 1)).data
    : undefined;

export const isUnfitSlotExpiry = (expiresAt: Date, now: Date) =>
  Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() - now.getTime() > UPLOAD_SLOT_CEILING_MS;
