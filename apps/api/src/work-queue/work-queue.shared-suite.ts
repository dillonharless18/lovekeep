import { MeetingId } from "@kin/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { alexAndSam } from "../testing/households";
import type { Job } from "./job";
import type { JobRunner, WorkQueue } from "./ports";

export type WorkQueueSubject = {
  readonly queue: WorkQueue;
  readonly runQueued: () => Promise<void>;
};

const processFirstMeeting: Job = {
  kind: "process-meeting",
  householdId: alexAndSam.id,
  meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
};
const processSecondMeeting: Job = {
  kind: "process-meeting",
  householdId: alexAndSam.id,
  meetingId: MeetingId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f"),
};

const inMeetingOrder = (jobs: readonly Job[]) =>
  [...jobs].sort((one, other) => one.meetingId.localeCompare(other.meetingId));

export const describeWorkQueue = (name: string, makeSubject: (runJob: JobRunner) => Promise<WorkQueueSubject>) => {
  describe(`WorkQueue: ${name}`, () => {
    const recording = async () => {
      const ran: Job[] = [];
      const subject = await makeSubject(async (job) => {
        ran.push(job);
      });
      const ranJobs = async () => {
        await subject.runQueued();
        return ran;
      };
      return { queue: subject.queue, ranJobs };
    };

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("runs nothing until a job is enqueued", async () => {
      const { ranJobs } = await recording();

      expect(await ranJobs()).toEqual([]);
    });

    it("runs an enqueued job once, naming the Household and Meeting it was given", async () => {
      const { queue, ranJobs } = await recording();

      await queue.enqueue(processFirstMeeting);

      expect(await ranJobs()).toEqual([processFirstMeeting]);
    });

    it("runs every job enqueued, the same job each time it's enqueued", async () => {
      const { queue, ranJobs } = await recording();

      await queue.enqueue(processFirstMeeting);
      await queue.enqueue(processSecondMeeting);
      await queue.enqueue(processFirstMeeting);

      expect(inMeetingOrder(await ranJobs())).toEqual([processFirstMeeting, processFirstMeeting, processSecondMeeting]);
    });

    it("enqueues a job even when running it fails", async () => {
      // A spy: a fake that runs a job inline logs the job's failure, and that stays out of the test output.
      vi.spyOn(console, "error").mockImplementation(() => {});
      const subject = await makeSubject(async () => {
        throw new TypeError("connection to Postgres lost");
      });

      await expect(subject.queue.enqueue(processFirstMeeting)).resolves.toBeUndefined();
    });
  });
};
