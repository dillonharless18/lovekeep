import { MeetingId, type HouseholdId, type MeetingStatus } from "@lovekeep/shared";
import { processingLease, uploadSlotOf, type Meeting, type Reveal } from "../meetings/core";
import type { MeetingsRepository } from "../meetings/ports";
import type { Job } from "../work-queue/job";
import { alexId, samId } from "./households";

export const firstMeetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");

export const processMeetingJob = (householdId: HouseholdId, meetingId: MeetingId): Job => ({
  kind: "process-meeting",
  householdId,
  meetingId,
});

const closedSlot = new Date("2026-11-20T00:15:00.000Z");

export const storeUploaded = async (
  repository: MeetingsRepository,
  meeting: Pick<Meeting, "householdId" | "id">,
  barredBy: readonly MeetingStatus[] = [],
) => {
  const stored = await repository.find(meeting.householdId, meeting.id);
  const heldNumber = stored ? uploadSlotOf(stored).slotNumber : 0;
  await repository.changeUploadSlot(meeting.householdId, meeting.id, { heldNumber, until: closedSlot, recordingNumber: 1 });
  return repository.markUploaded(meeting.householdId, meeting.id, heldNumber + 1, barredBy);
};

export const storeFailed = async (repository: MeetingsRepository, meeting: Pick<Meeting, "householdId" | "id">) => {
  await storeUploaded(repository, meeting);
  const lease = processingLease(new Date("2026-11-20T00:20:00.000Z"));
  await repository.startProcessing(meeting.householdId, meeting.id, lease);
  return repository.endProcessing(meeting.householdId, meeting.id, lease, { status: "failed", reason: "analysis-failed" });
};

export const revealedAt = (givenAt: Date): readonly Reveal[] => [alexId, samId].map((memberId) => ({ memberId, givenAt }));
