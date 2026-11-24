import type { HouseholdId } from "@kin/shared";
import type { MeetingAudio } from "./ports";

export const UPLOAD_SLOT_CEILING_MS = 60 * 60_000;

export const householdPrefixOf = (householdId: HouseholdId) => `${householdId}/`;

export const blobNameOf = ({ householdId, meetingId }: MeetingAudio) => `${householdPrefixOf(householdId)}${meetingId}`;

export const outlivesCeiling = (expiresAt: Date, now: Date) =>
  expiresAt.getTime() - now.getTime() > UPLOAD_SLOT_CEILING_MS;
