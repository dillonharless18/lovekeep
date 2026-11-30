import { MeetingId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam } from "../testing/households";
import { makeFakeWorkQueue } from "./fake-work-queue";
import type { Job } from "./job";
import { describeWorkQueue } from "./work-queue.shared-suite";

describeWorkQueue("in-memory fake that runs each job inline", async (runJob) => ({
  queue: makeFakeWorkQueue(runJob),
  runQueued: async () => {},
}));

describe("the fake work queue, told it's down", () => {
  const job: Job = {
    kind: "process-meeting",
    householdId: alexAndSam.id,
    meetingId: MeetingId.parse("7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"),
  };

  it("refuses jobs and runs none of them until it comes back", async () => {
    const ran: Job[] = [];
    const queue = makeFakeWorkQueue(async (each) => {
      ran.push(each);
    });

    queue.goesDown();
    await expect(queue.enqueue(job)).rejects.toThrow("down");
    queue.comesBack();
    await queue.enqueue(job);

    expect(ran).toEqual([job]);
  });
});
