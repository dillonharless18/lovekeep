import { beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { systemClock } from "../clock/system-clock";
import { systemPause } from "../clock/system-pause";
import { errorNameOf } from "../logging/error-name";
import { decideLiveQueueTests } from "../testing/aws-test-corner";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import type { HeldMessage } from "./core";
import { makeFakeJobRunner } from "./fake-job-runner";
import { makeLiveTestMessages } from "./live-test-messages";
import type { WorkQueueReader } from "./ports";
import { runTestQueueUntilEmpty } from "./run-test-queue-until-empty";
import { makeSqsWorkQueue, makeSqsWorkQueueReader } from "./sqs-work-queue";
import { startWorkLoop } from "./work-loop";
import { describeWorkQueueReader, takeInAFewTries } from "./work-queue-reader.shared-suite";
import { describeWorkQueue } from "./work-queue.shared-suite";

const region = process.env.AWS_REGION ?? "";
const work = process.env.LOVEKEEP_AWS_TEST_QUEUE_URL ?? "";
const deadLetters = process.env.LOVEKEEP_AWS_TEST_DEAD_LETTER_QUEUE_URL ?? "";
const decision = decideLiveQueueTests({ region, work, deadLetters });
if (decision.kind === "refuse") throw new Error(decision.reason);

const SHORT_LEASE = { leaseSeconds: 3, waitSeconds: 2 };
const LONG_LEASE = { leaseSeconds: 15, waitSeconds: 2 };
const LONGER_THAN_THE_QUEUES_OWN_WAIT = 6;
const TRIES_TO_SEE_IT_SET_ASIDE = 8;
const job = processMeetingJob(alexAndSam.id, firstMeetingId);

const passSeconds = (seconds: number) => systemPause(seconds * 1_000);
const time = { clock: systemClock, pause: systemPause };
const record = (line: string) => console.log(line);
const answerTo = (asked: Promise<void>) =>
  asked.then(
    () => "accepted",
    (error: unknown) => `refused as ${errorNameOf(error)}`,
  );
type Noted = { readonly held: HeldMessage | undefined; readonly leaseEndsAt: number };
const takeNotingItsLease = async (reader: WorkQueueReader, triesLeft = 5): Promise<Noted> => {
  const leaseEndsAt = systemClock.now().getTime() + LONG_LEASE.leaseSeconds * 1_000;
  const held = await reader.takeNext(LONG_LEASE);
  return held || triesLeft === 1 ? { held, leaseEndsAt } : takeNotingItsLease(reader, triesLeft - 1);
};
const takingOnlyOn = (terms: typeof SHORT_LEASE, reader: WorkQueueReader): WorkQueueReader => ({
  ...reader,
  takeNext: () => reader.takeNext(terms),
});

describe.skipIf(decision.kind === "skip")("on real SQS (runs only with both test queues' URLs and AWS_REGION set)", () => {
  const connect = () => {
    const reader = makeSqsWorkQueueReader({ region, queueUrl: work });
    const deadLetterReader = makeSqsWorkQueueReader({ region, queueUrl: deadLetters });
    const queue = makeSqsWorkQueue({ region, queueUrl: work });
    return { reader, own: makeLiveTestMessages({ ...time, queue, reader, deadLetterReader, report: record }) };
  };
  const connectForOneTest = () => {
    const connected = connect();
    onTestFinished(connected.own.clearUp);
    return connected;
  };

  beforeAll(() => connect().own.clearUp());

  describeWorkQueue("Amazon SQS, read by the work loop", async (runJob) => {
    const { own } = connectForOneTest();
    return { queue: own, runQueued: () => runTestQueueUntilEmpty({ ...time, reader: takingOnlyOn(LONG_LEASE, own.reader), runJob }) };
  });

  describeWorkQueueReader(
    "Amazon SQS",
    async () => {
      const { own } = connectForOneTest();
      return { put: own.enqueue, reader: own.reader, passSeconds, deadLetters: own.deadLetters };
    },
    { wrongEmptyAnswersAllowed: 3 },
  );

  it("waits for a message as long as it's told to, not as long as the queue's own setting", async () => {
    const { own } = connectForOneTest();
    const askedAt = systemClock.now().getTime();

    await own.reader.takeNext({ ...SHORT_LEASE, waitSeconds: LONGER_THAN_THE_QUEUES_OWN_WAIT });

    expect(systemClock.now().getTime() - askedAt).toBeGreaterThan((LONGER_THAN_THE_QUEUES_OWN_WAIT - 1) * 1_000);
  });

  it("sets a job that fails every time aside in the dead-letter queue", async () => {
    const { own } = connectForOneTest();
    const runner = makeFakeJobRunner({ failsWith: new TypeError("no transcript") });
    await own.enqueue(job);

    onTestFinished(startWorkLoop({ ...time, reader: takingOnlyOn(SHORT_LEASE, own.reader), runJob: runner.run }));
    let setAside = await own.deadLetters();
    for (let tries = 1; setAside.length === 0 && tries < TRIES_TO_SEE_IT_SET_ASIDE; tries += 1) setAside = await own.deadLetters();

    expect(setAside).toEqual([job]);
    expect(runner.attempts()).toContainEqual(job);
  });

  it("records what SQS does with a late letGo, once someone else holds the message", async () => {
    const { own } = connectForOneTest();
    await own.enqueue(job);
    const first = await takeInAFewTries(own.reader, SHORT_LEASE.leaseSeconds);
    await passSeconds(SHORT_LEASE.leaseSeconds + 1);
    const { held: second, leaseEndsAt } = await takeNotingItsLease(own.reader);
    if (!first || !second) return record("Late letGo: inconclusive, a take brought nothing");

    const answer = await answerTo(own.reader.letGo(first));
    const takes = [await own.reader.takeNext(LONG_LEASE), await own.reader.takeNext(LONG_LEASE)];
    const isExposed = takes.some((held) => held !== undefined) || (await own.deadLetters()).length > 0;
    if (systemClock.now().getTime() >= leaseEndsAt) return record(`Late letGo: ${answer}; inconclusive, the second lease ran out`);

    record(`Late letGo: ${answer}; ${isExposed ? "exposed the message" : "the message stayed hidden in 2 takes and the dead-letter queue"}`);
  });

  it("records what SQS does with a late finish, before anyone else takes the message", async () => {
    const { own, reader } = connectForOneTest();
    await own.enqueue(job);
    const held = await takeInAFewTries(own.reader, SHORT_LEASE.leaseSeconds);
    if (!held) return record("Late finish: inconclusive, the first take brought nothing");
    await passSeconds(SHORT_LEASE.leaseSeconds + 1);

    const answer = await answerTo(reader.finish(held));
    const isStillThere = (await takeInAFewTries(own.reader)) !== undefined;

    record(`Late finish: ${answer}; ${isStillThere ? "the message was still there" : "no later take brought the message"}`);
  });
});
