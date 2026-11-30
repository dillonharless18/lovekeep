import { HouseholdId, MeetingId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import type { Job } from "./job";
import type { WorkQueue } from "./ports";

export type WorkQueueSubject = {
  readonly queue: WorkQueue;
  readonly ranJobs: () => Promise<readonly Job[]>;
};

const alexAndSamsId = HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f");

const processFirstMeeting: Job = {
  kind: "process-meeting",
  householdId: alexAndSamsId,
  meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
};
const processSecondMeeting: Job = {
  kind: "process-meeting",
  householdId: alexAndSamsId,
  meetingId: MeetingId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f"),
};

const inMeetingOrder = (jobs: readonly Job[]) =>
  [...jobs].sort((one, other) => one.meetingId.localeCompare(other.meetingId));

export const describeWorkQueue = (name: string, makeSubject: () => Promise<WorkQueueSubject>) => {
  describe(`WorkQueue: ${name}`, () => {
    it("runs nothing until a job is enqueued", async () => {
      const subject = await makeSubject();

      expect(await subject.ranJobs()).toEqual([]);
    });

    it("runs an enqueued job once, naming the Household and Meeting it was given", async () => {
      const subject = await makeSubject();

      await subject.queue.enqueue(processFirstMeeting);

      expect(await subject.ranJobs()).toEqual([processFirstMeeting]);
    });

    it("runs every job enqueued, the same job each time it's enqueued", async () => {
      const subject = await makeSubject();

      await subject.queue.enqueue(processFirstMeeting);
      await subject.queue.enqueue(processSecondMeeting);
      await subject.queue.enqueue(processFirstMeeting);

      expect(inMeetingOrder(await subject.ranJobs())).toEqual([
        processFirstMeeting,
        processFirstMeeting,
        processSecondMeeting,
      ]);
    });
  });
};
