import { expect, it } from "vitest";
import { makeFakeTime } from "../clock/fake-time";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import { makeFakeWorkQueueReader } from "./fake-work-queue-reader";
import type { Job } from "./job";
import type { WorkQueueReader } from "./ports";
import { runTestQueueUntilEmpty } from "./run-test-queue-until-empty";

const job = processMeetingJob(alexAndSam.id, firstMeetingId);

const makeSubject = (change: (reader: WorkQueueReader) => Partial<WorkQueueReader> = () => ({})) => {
  const time = makeFakeTime(new Date("2026-11-20T17:00:00.000Z"));
  const queue = makeFakeWorkQueueReader(time, { takesAllowed: 2 });
  const ran: Job[] = [];
  const runJob = async (next: Job) => void ran.push(next);
  const run = () =>
    runTestQueueUntilEmpty({ reader: { ...queue, ...change(queue) }, runJob, clock: time, pause: time.pause, log: () => {} });
  return { time, queue, ran, run };
};

it("runs what's waiting, though the queue first answers nothing wrongly", async () => {
  let takes = 0;
  const { queue, ran, run } = makeSubject((reader) => ({
    takeNext: async (terms) => {
      takes += 1;
      return takes === 1 ? undefined : reader.takeNext(terms);
    },
  }));
  queue.put(job);

  await run();

  expect(ran).toEqual([job]);
});

it("runs nothing more once it has returned", async () => {
  const { time, queue, ran, run } = makeSubject();

  await run();
  queue.put(job);
  await time.pause(60_000);

  expect(ran).toEqual([]);
});

it("fails with the queue's own error when the queue can't be read, instead of waiting for it to empty", async () => {
  const { queue, run } = makeSubject();
  queue.breaks("takeNext");

  await expect(run()).rejects.toThrow("takeNext is broken");
});

it("fails when the queue never empties", async () => {
  const { run } = makeSubject((reader) => ({
    takeNext: async (terms) => {
      await reader.takeNext({ ...terms, waitSeconds: 1 });
      return { message: job, receipt: "another-run" };
    },
  }));

  await expect(run()).rejects.toThrow("The queue didn't empty in time");
});
