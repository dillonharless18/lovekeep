import { describe, expect, it, vi } from "vitest";
import { makeFakeTime } from "../clock/fake-time";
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
const TERMS = { leaseSeconds: 5, waitSeconds: 2 };

const connection = { region: "us-east-1", credentials: { accessKeyId: "test-key", secretAccessKey: "test-secret" } };

const makeSubject = (
  answerInstead?: Parameters<typeof makeStandInSqs>[2],
  settings: { readonly region?: string; readonly timeoutMs?: number } = {},
) => {
  const time = makeFakeTime(new Date("2026-11-20T17:00:00.000Z"));
  const sqs = makeStandInSqs(time, { queueUrl, maxReceiveCount: TAKES_ALLOWED }, answerInstead);
  const config = { ...connection, requestHandler: sqs.requestHandler, queueUrl, ...settings };
  return { time, sqs, queue: makeSqsWorkQueue(config), reader: makeSqsWorkQueueReader(config) };
};

const runAllWaiting = async (reader: WorkQueueReader, runJob: JobRunner) => {
  const handle = handleQueuedWork(runJob);
  for (let held = await reader.takeNext(TERMS); held; held = await reader.takeNext(TERMS)) {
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
  const { time, sqs, queue, reader } = makeSubject();
  return {
    put: queue.enqueue,
    reader,
    passSeconds: (seconds) => time.pause(seconds * 1_000),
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

  it("hands out a message that isn't JSON as its text", async () => {
    const { sqs, reader } = makeSubject();
    sqs.put("process-meeting");

    expect(await reader.takeNext(TERMS)).toMatchObject({ message: "process-meeting" });
  });

  it("asks SQS to wait for a message as long as it's told to", async () => {
    const { time, reader } = makeSubject();

    await reader.takeNext({ leaseSeconds: 5, waitSeconds: 7 });

    expect(time.now()).toEqual(new Date("2026-11-20T17:00:07.000Z"));
  });

  it.each([
    ["enqueuing", ({ queue }: ReturnType<typeof makeSubject>) => queue.enqueue(job)],
    ["taking", ({ reader }: ReturnType<typeof makeSubject>) => reader.takeNext(TERMS)],
    ["finishing", ({ reader }: ReturnType<typeof makeSubject>) => reader.finish({ message: job, receipt: "receipt" })],
    ["holding on", ({ reader }: ReturnType<typeof makeSubject>) => reader.keepHolding({ message: job, receipt: "receipt" }, TERMS.leaseSeconds)],
  ])("fails %s with only SQS's error name, never the AWS account its message holds", async (_, ask) => {
    const refused = makeSubject(() => sqsError("AccessDenied", `not authorized on arn:aws:sqs:us-east-1:${accountId}:work`));

    const failure = await ask(refused).then(
      () => undefined,
      (error: unknown) => error,
    );

    expect(failure).toMatchObject({ name: "AccessDenied", message: "Work queue failed: AccessDenied" });
    expect(failure).not.toHaveProperty("cause");
  });

  it("fails in the wrong region instead of following the queue's URL, and writes nothing to the console", async () => {
    // The SDK would write the whole queue URL, AWS account included, straight to the console: only the calls can show it doesn't.
    const written = (["log", "info", "warn", "error"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    const { sqs, queue, reader } = makeSubject(undefined, { region: "us-west-2" });

    const answers = await Promise.allSettled([queue.enqueue(job), reader.takeNext(TERMS)]);
    const lines = written.flatMap(({ mock }) => mock.calls);
    written.forEach((spy) => spy.mockRestore());

    expect(answers.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    expect(sqs.bodies()).toEqual([]);
    expect(lines).toEqual([]);
  });

  it("gives up on an SQS that never answers", async () => {
    const { reader } = makeSubject(() => "never", { timeoutMs: 20 });

    await expect(reader.takeNext(TERMS)).rejects.toThrow("Work queue failed: AbortError");
  });

  it.each([`http://sqs.us-east-1.amazonaws.com/${accountId}/work`, `${accountId}/work`, ""])(
    "refuses the queue URL '%s', without repeating it",
    (unfit) => {
      for (const make of [makeSqsWorkQueue, makeSqsWorkQueueReader]) {
        expect(() => make({ ...connection, queueUrl: unfit })).toThrow(/^The work queue's URL must be an https URL$/);
      }
    },
  );
});
