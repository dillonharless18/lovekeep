import { MeetingId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import type { HeldMessage } from "./core";
import type { Job } from "./job";
import type { WorkQueueReader } from "./ports";

export const TAKES_ALLOWED = 2;

export type WorkQueueReaderSubject = {
  readonly put: (job: Job) => Promise<void>;
  readonly reader: WorkQueueReader;
  readonly passSeconds: (seconds: number) => Promise<void>;
  readonly deadLetters: () => Promise<readonly unknown[]>;
};

const WAIT = 2;
const LEASE = 5;
const LONGER_LEASE = 15;
const TRIES_TO_TAKE = 5;

const job = processMeetingJob(alexAndSam.id, firstMeetingId);
const otherJob = processMeetingJob(alexAndSam.id, MeetingId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f"));

// SQS can rarely answer "nothing" while it still holds a message:
// https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-short-and-long-polling.html
export const takeInAFewTries = async (reader: WorkQueueReader, leaseSeconds = LEASE) => {
  for (let tries = 0; tries < TRIES_TO_TAKE; tries += 1) {
    const held = await reader.takeNext({ leaseSeconds, waitSeconds: WAIT });
    if (held) return held;
  }
  return undefined;
};

const takeWaiting = async (reader: WorkQueueReader, leaseSeconds = LEASE) => {
  const held = await takeInAFewTries(reader, leaseSeconds);
  if (held) return held;
  throw new Error("The queue handed out nothing, though a message should be waiting");
};

const finishAll = async (reader: WorkQueueReader, taken: readonly (HeldMessage | undefined)[]) => {
  for (const held of taken) if (held) await reader.finish(held);
};

const messagesOf = (...taken: readonly (HeldMessage | undefined)[]) => taken.flatMap((held) => (held ? [held.message] : []));

const takeAndFinish = async (reader: WorkQueueReader) => {
  const held = await reader.takeNext({ leaseSeconds: LEASE, waitSeconds: WAIT });
  await finishAll(reader, [held]);
  return held;
};

export const takeOnArrival = async (
  { put, reader, passSeconds }: Pick<WorkQueueReaderSubject, "put" | "reader" | "passSeconds">,
  wrongEmptyAnswersAllowed: number,
) => {
  let isTimeUp = false;
  const takeUntilTimeIsUp = async () => {
    let held = await reader.takeNext({ leaseSeconds: LONGER_LEASE, waitSeconds: 20 });
    for (let empty = 0; !held && !isTimeUp && empty < wrongEmptyAnswersAllowed; empty += 1) {
      held = await reader.takeNext({ leaseSeconds: LONGER_LEASE, waitSeconds: 20 });
    }
    return held;
  };

  const taking = takeUntilTimeIsUp();
  const endedAnyway = taking.catch(() => passSeconds(LONGER_LEASE));
  try {
    await passSeconds(1);
    await put(job);
    return await Promise.race([taking, passSeconds(10)]);
  } finally {
    isTimeUp = true;
    await finishAll(reader, [(await endedAnyway) || (await takeInAFewTries(reader))]);
  }
};

export const describeWorkQueueReader = (
  name: string,
  makeSubject: () => Promise<WorkQueueReaderSubject>,
  { wrongEmptyAnswersAllowed = 0 }: { readonly wrongEmptyAnswersAllowed?: number } = {},
) => {
  describe(`WorkQueueReader: ${name}`, () => {
    it("takes nothing from an empty queue", async () => {
      const { reader } = await makeSubject();

      expect(messagesOf(await takeAndFinish(reader))).toEqual([]);
    });

    it("hands out a message that arrives while it waits, well before the wait ends", async () => {
      const early = await takeOnArrival(await makeSubject(), wrongEmptyAnswersAllowed);

      expect(early).toMatchObject({ message: job });
    });

    it("takes each queued message, and none twice while it's held", async () => {
      const { put, reader } = await makeSubject();
      await put(job);
      await put(otherJob);

      const first = await takeWaiting(reader, LONGER_LEASE);
      const second = await takeWaiting(reader, LONGER_LEASE);
      const third = await reader.takeNext({ leaseSeconds: LEASE, waitSeconds: WAIT });
      await finishAll(reader, [first, second, third]);

      expect([first.message, second.message]).toEqual(expect.arrayContaining([job, otherJob]));
      expect(messagesOf(third)).toEqual([]);
    });

    it("never hands out a finished message again", async () => {
      const { put, reader, passSeconds, deadLetters } = await makeSubject();
      await put(job);

      await reader.finish(await takeWaiting(reader));
      await passSeconds(LEASE);

      expect(messagesOf(await takeAndFinish(reader))).toEqual([]);
      expect(await deadLetters()).toEqual([]);
    });

    it("hands out a message again once its lease runs out unfinished", async () => {
      const { put, reader, passSeconds } = await makeSubject();
      await put(job);

      await takeWaiting(reader);
      await passSeconds(LEASE);
      const again = await takeWaiting(reader);
      await reader.finish(again);

      expect(again.message).toEqual(job);
    });

    it("keeps holding a message past its first lease, until the new one runs out", async () => {
      const { put, reader, passSeconds } = await makeSubject();
      await put(job);

      await reader.keepHolding(await takeWaiting(reader), LONGER_LEASE);
      await passSeconds(LEASE + 1);
      const whileHeld = await takeAndFinish(reader);
      expect(messagesOf(whileHeld)).toEqual([]);
      await passSeconds(LONGER_LEASE - LEASE - 1);
      const afterwards = await takeWaiting(reader);
      await reader.finish(afterwards);

      expect(afterwards.message).toEqual(job);
    });

    it("hands out a message again at once when it's let go", async () => {
      const { put, reader } = await makeSubject();
      await put(job);

      await reader.letGo(await takeWaiting(reader, LONGER_LEASE));
      const again = await takeWaiting(reader);
      await reader.finish(again);

      expect(again.message).toEqual(job);
    });

    it("sets a message aside once it has been taken as often as allowed and never finished", async () => {
      const { put, reader, deadLetters } = await makeSubject();
      await put(job);
      for (let takes = 0; takes < TAKES_ALLOWED; takes += 1) await reader.letGo(await takeWaiting(reader));

      const taken: (HeldMessage | undefined)[] = [];
      let setAside: readonly unknown[] = [];
      while (setAside.length === 0 && taken.length < TRIES_TO_TAKE) {
        taken.push(await takeAndFinish(reader));
        setAside = await deadLetters();
      }

      expect(messagesOf(...taken)).toEqual([]);
      expect(setAside).toEqual([job]);
    });
  });
};
