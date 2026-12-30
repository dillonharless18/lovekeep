import { beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { systemClock } from "../clock/system-clock";
import { systemPause } from "../clock/system-pause";
import { errorNameOf } from "../logging/error-name";
import { decideTestQueues } from "../testing/aws-test-corner";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import { makeFakeJobRunner } from "./fake-job-runner";
import { makeOwnMessages } from "./own-messages";
import type { WorkQueueReader } from "./ports";
import { runUntilEmpty } from "./run-until-empty";
import { makeSqsWorkQueue, makeSqsWorkQueueReader } from "./sqs-work-queue";
import { startWorkLoop } from "./work-loop";
import { describeWorkQueueReader } from "./work-queue-reader.shared-suite";
import { describeWorkQueue } from "./work-queue.shared-suite";

const region = process.env.AWS_REGION ?? "";
const work = process.env.LOVEKEEP_AWS_TEST_QUEUE_URL ?? "";
const deadLetters = process.env.LOVEKEEP_AWS_TEST_DEAD_LETTER_QUEUE_URL ?? "";
const isAsked = region !== "" && work !== "" && deadLetters !== "";
const corner = decideTestQueues({ work, deadLetters });
if (isAsked && corner.kind === "refuse") throw new Error(corner.reason);

const SHORT_LEASE = { leaseSeconds: 3, waitSeconds: 2 };
const LONG_LEASE = { leaseSeconds: 20, waitSeconds: 2 };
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
const takingOnlyOn = (terms: typeof SHORT_LEASE, reader: WorkQueueReader): WorkQueueReader => ({
  ...reader,
  takeNext: () => reader.takeNext(terms),
});

describe.skipIf(!isAsked)("on real SQS (runs only with both test queues' URLs and AWS_REGION set)", () => {
  const connect = () => {
    const reader = makeSqsWorkQueueReader({ region, queueUrl: work });
    const deadLetterReader = makeSqsWorkQueueReader({ region, queueUrl: deadLetters });
    const queue = makeSqsWorkQueue({ region, queueUrl: work });
    return { reader, own: makeOwnMessages({ ...time, queue, reader, deadLetterReader, report: record }) };
  };
  const connectForOneTest = () => {
    const connected = connect();
    onTestFinished(connected.own.clearUp);
    return connected;
  };

  beforeAll(() => connect().own.clearUp());

  describeWorkQueue("Amazon SQS, read by the work loop", async (runJob) => {
    const { own } = connectForOneTest();
    return { queue: own, runQueued: () => runUntilEmpty({ ...time, reader: takingOnlyOn(LONG_LEASE, own.reader), runJob }) };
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
    const first = await own.reader.takeNext(SHORT_LEASE);
    await passSeconds(SHORT_LEASE.leaseSeconds + 1);
    const second = await own.reader.takeNext(LONG_LEASE);

    const answer = first ? await answerTo(own.reader.letGo(first)) : "not tried";
    const isHandedOut = (await own.reader.takeNext(LONG_LEASE)) !== undefined;
    const isExposed = isHandedOut || (await own.deadLetters()).length > 0;

    record(`Late letGo: ${answer}; held again first: ${second !== undefined}; exposed the message: ${isExposed}`);
  });

  it("records what SQS does with a late finish, before anyone else takes the message", async () => {
    const { own, reader } = connectForOneTest();
    await own.enqueue(job);
    const held = await own.reader.takeNext(SHORT_LEASE);
    await passSeconds(SHORT_LEASE.leaseSeconds + 1);

    const answer = held ? await answerTo(reader.finish(held)) : "not tried";
    const isStillThere = (await own.reader.takeNext(LONG_LEASE)) !== undefined;

    record(`Late finish: ${answer}; message still there: ${isStillThere}`);
  });
});
