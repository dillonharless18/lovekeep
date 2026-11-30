import { MeetingId, type HouseholdId } from "@kin/shared";
import type { Job } from "../work-queue/job";

export const firstMeetingId = MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d");

export const processMeetingJob = (householdId: HouseholdId, meetingId: MeetingId): Job => ({
  kind: "process-meeting",
  householdId,
  meetingId,
});
