import { describe, expect, it } from "vitest";
import { alexAndSam } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { makeFakeJobRunner } from "./fake-job-runner";
import { makeFakeWorkQueue } from "./fake-work-queue";
import type { Job } from "./job";
import { describeWorkQueue } from "./work-queue.shared-suite";

const ignoreLog = () => {};

describeWorkQueue("in-memory fake that runs each job inline", async (runJob) => ({
  queue: makeFakeWorkQueue(runJob, ignoreLog),
  runQueued: async () => {},
}));

describe("the fake work queue", () => {
  const job: Job = { kind: "process-meeting", householdId: alexAndSam.id, meetingId: firstMeetingId };

  it("refuses jobs while it's down, and runs none of them until it comes back", async () => {
    const runner = makeFakeJobRunner();
    const queue = makeFakeWorkQueue(runner.run, ignoreLog);

    queue.goesDown();
    await expect(queue.enqueue(job)).rejects.toThrow("down");
    queue.comesBack();
    await queue.enqueue(job);

    expect(runner.attempts()).toEqual([job]);
  });

  it("logs only the failed job's error name", async () => {
    const lines: string[] = [];
    const queue = makeFakeWorkQueue(makeFakeJobRunner({ failsWith: new TypeError("connection to Postgres lost") }).run, (line) =>
      lines.push(line),
    );

    await queue.enqueue(job);

    expect(lines).toEqual(["Job failed: TypeError"]);
  });
});
