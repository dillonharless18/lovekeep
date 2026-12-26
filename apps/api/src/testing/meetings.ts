import { MeetingId, type HouseholdId, type MeetingStatus } from "@kin/shared";
import type { Meeting } from "../meetings/core";
import type { MeetingsRepository } from "../meetings/ports";
import type { Job } from "../work-queue/job";
import { recordingVersion } from "./recording";

export const firstMeetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");

export const processMeetingJob = (householdId: HouseholdId, meetingId: MeetingId): Job => ({
  kind: "process-meeting",
  householdId,
  meetingId,
});

export const storeUploaded = (
  repository: MeetingsRepository,
  meeting: Pick<Meeting, "householdId" | "id">,
  barredBy: readonly MeetingStatus[] = [],
) => repository.markUploaded(meeting.householdId, meeting.id, recordingVersion, barredBy);
