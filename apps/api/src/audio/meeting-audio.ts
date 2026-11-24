import type { HouseholdId } from "@kin/shared";

export const UPLOAD_SLOT_CEILING_MS = 60 * 60_000;

export const containerNameOf = (prefix: string, householdId: HouseholdId) => `${prefix}-${householdId}`;

export const outlivesCeiling = (expiresAt: Date, now: Date) =>
  expiresAt.getTime() - now.getTime() > UPLOAD_SLOT_CEILING_MS;
