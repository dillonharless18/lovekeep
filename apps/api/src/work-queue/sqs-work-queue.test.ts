import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import { handleQueuedWork } from "./handle-queued-work";
import type { JobRunner, WorkQueueReader } from "./ports";
import { makeSqsWorkQueue, makeSqsWorkQueueReader } from "./sqs-work-queue";
import { makeStandInSqs, sqsError } from "./stand-in-sqs";
import { describeWorkQueueReader, TAKES_ALLOWED } from "./work-queue-reader.shared-suite";
import { describeWorkQueue } from "./work-queue.shared-suite";

const accountId = "123456789012";
const queueUrl = `https://sqs.us-east-1.amazonaws.com/${accountId}/work`;
const job = processMeetingJob(alexAndSam.id, firstMeetingId);
const LEASE = 5;

const makeSubject = (answerInstead?: Parameters<typeof makeStandInSqs>[2], timeoutMs?: number) => {
  const clock = makeFakeClock(new Date("2026-11-20T17:00:00.000Z"));
  const sqs = makeStandInSqs(clock, { queueUrl, maxReceiveCount: TAKES_ALLOWED }, answerInstead);
  const config = { client: sqs.client, queueUrl, ...(timeoutMs === undefined ? {} : { timeoutMs }) };
  return { clock, sqs, queue: makeSqsWorkQueue(config), reader: makeSqsWorkQueueReader(config) };
};

const runAllWaiting = async (reader: WorkQueueReader, runJob: JobRunner) => {
  const handle = handleQueuedWork(runJob);
  for (let held = await reader.takeNext(LEASE); held; held = await reader.takeNext(LEASE)) {
    const taken = held;
    await handle(taken.message).then(
      () => reader.finish(taken),
      () => {},
    );
  }
};

describeWorkQueue("Amazon SQS's client over a stand-in SQS", async (runJob) => {
  const { queue, reader } = makeSubject();
  return { queue, runQueued: () => runAllWaiting(reader, runJob) };
});

describeWorkQueueReader("Amazon SQS's client over a stand-in SQS", async () => {
  const { clock, sqs, queue, reader } = makeSubject();
  return {
    queue,
    reader,
    passSeconds: async (seconds) => clock.set(new Date(clock.now().getTime() + seconds * 1_000)),
    deadLetters: async () => sqs.deadLetters().map((body): unknown => JSON.parse(body)),
  };
});

describe("the SQS work queue", () => {
  it("sends a job as its JSON and nothing else", async () => {
    const { sqs, queue } = makeSubject();

    await queue.enqueue(job);

    expect(sqs.bodies()).toEqual([
      `{"kind":"process-meeting","householdId":"${alexAndSam.id}","meetingId":"${firstMeetingId}"}`,
    ]);
  });

  it("hands out a message that isn't JSON as its text, so running it fails and SQS sets it aside", async () => {
    const { sqs, reader } = makeSubject();
    sqs.put("process-meeting");

    expect(await reader.takeNext(LEASE)).toMatchObject({ message: "process-meeting" });
  });

  it("leaves a message alone when an earlier taker finishes it after its lease ran out", async () => {
    const { clock, sqs, queue, reader } = makeSubject();
    await queue.enqueue(job);
    const early = await reader.takeNext(LEASE);
    clock.set(new Date(clock.now().getTime() + LEASE * 1_000));
    await reader.takeNext(LEASE);

    if (early) await reader.finish(early);

    expect(sqs.bodies()).toHaveLength(1);
  });

  it.each([
    ["enqueuing", ({ queue }: ReturnType<typeof makeSubject>) => queue.enqueue(job)],
    ["taking", ({ reader }: ReturnType<typeof makeSubject>) => reader.takeNext(LEASE)],
    ["finishing", ({ reader }: ReturnType<typeof makeSubject>) => reader.finish({ message: job, receipt: "receipt" })],
    ["holding on", ({ reader }: ReturnType<typeof makeSubject>) => reader.keepHolding({ message: job, receipt: "receipt" }, LEASE)],
  ])("fails %s with only SQS's error name, never the AWS account its message holds", async (_, ask) => {
    const refused = makeSubject(() => sqsError("AccessDenied", `not authorized on arn:aws:sqs:us-east-1:${accountId}:work`));

    const failure = await ask(refused).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(failure).toMatchObject({ name: "AccessDenied", message: "Work queue failed: AccessDenied" });
    expect(failure).not.toHaveProperty("cause");
  });

  it("gives up on an SQS that never answers", async () => {
    const { reader } = makeSubject(() => "never", 20);

    await expect(reader.takeNext(LEASE)).rejects.toThrow("Work queue failed: AbortError");
  });

  it.each([`http://sqs.us-east-1.amazonaws.com/${accountId}/work`, `${accountId}/work`, ""])(
    "refuses the queue URL '%s', without repeating it",
    (unfit) => {
      const { sqs } = makeSubject();

      for (const make of [makeSqsWorkQueue, makeSqsWorkQueueReader]) {
        expect(() => make({ client: sqs.client, queueUrl: unfit })).toThrow(/^The work queue's URL must be an https URL$/);
      }
    },
  );
});
