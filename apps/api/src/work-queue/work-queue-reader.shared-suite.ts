import { MeetingId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import type { WorkQueue, WorkQueueReader } from "./ports";

export const TAKES_ALLOWED = 2;

export type WorkQueueReaderSubject = {
  readonly queue: WorkQueue;
  readonly reader: WorkQueueReader;
  readonly passSeconds: (seconds: number) => Promise<void>;
  readonly deadLetters: () => Promise<readonly unknown[]>;
};

const LEASE = 5;
const LONGER_LEASE = 15;
const TRIES_TO_TAKE = 5;

const job = processMeetingJob(alexAndSam.id, firstMeetingId);
const otherJob = processMeetingJob(alexAndSam.id, MeetingId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f"));

// SQS can rarely answer "nothing" while it still holds a message:
// https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-short-and-long-polling.html
const takeWaiting = async (reader: WorkQueueReader, leaseSeconds = LEASE) => {
  for (let tries = 0; tries < TRIES_TO_TAKE; tries += 1) {
    const held = await reader.takeNext(leaseSeconds);
    if (held) return held;
  }
  throw new Error("The queue handed out nothing, though a message should be waiting");
};

export const describeWorkQueueReader = (name: string, makeSubject: () => Promise<WorkQueueReaderSubject>) => {
  describe(`WorkQueueReader: ${name}`, () => {
    it("takes nothing from an empty queue", async () => {
      const { reader } = await makeSubject();

      expect(await reader.takeNext(LEASE)).toBeUndefined();
    });

    it("takes each queued message, and none twice while it's held", async () => {
      const { queue, reader } = await makeSubject();
      await queue.enqueue(job);
      await queue.enqueue(otherJob);

      const first = await takeWaiting(reader, LONGER_LEASE);
      const second = await takeWaiting(reader, LONGER_LEASE);

      expect([first.message, second.message]).toEqual(expect.arrayContaining([job, otherJob]));
      expect(await reader.takeNext(LEASE)).toBeUndefined();
      await reader.finish(first);
      await reader.finish(second);
    });

    it("never hands out a finished message again", async () => {
      const { queue, reader, passSeconds, deadLetters } = await makeSubject();
      await queue.enqueue(job);

      await reader.finish(await takeWaiting(reader));
      await passSeconds(LEASE);

      expect(await reader.takeNext(LEASE)).toBeUndefined();
      expect(await deadLetters()).toEqual([]);
    });

    it("hands out a message again once its lease runs out unfinished", async () => {
      const { queue, reader, passSeconds } = await makeSubject();
      await queue.enqueue(job);

      await takeWaiting(reader);
      await passSeconds(LEASE);
      const again = await takeWaiting(reader);

      expect(again.message).toEqual(job);
      await reader.finish(again);
    });

    it("keeps holding a message past its first lease, until the new one runs out", async () => {
      const { queue, reader, passSeconds } = await makeSubject();
      await queue.enqueue(job);

      await reader.keepHolding(await takeWaiting(reader), LONGER_LEASE);
      await passSeconds(LEASE + 1);
      const whileHeld = await reader.takeNext(LEASE);
      await passSeconds(LONGER_LEASE - LEASE - 1);
      const afterwards = await takeWaiting(reader);

      expect(whileHeld).toBeUndefined();
      expect(afterwards.message).toEqual(job);
      await reader.finish(afterwards);
    });

    it("hands out a message again at once when it's let go", async () => {
      const { queue, reader } = await makeSubject();
      await queue.enqueue(job);

      await reader.letGo(await takeWaiting(reader, LONGER_LEASE));
      const again = await takeWaiting(reader);

      expect(again.message).toEqual(job);
      await reader.finish(again);
    });

    it("sets a message aside once it has been taken as often as allowed and never finished", async () => {
      const { queue, reader, deadLetters } = await makeSubject();
      await queue.enqueue(job);

      for (let takes = 0; takes < TAKES_ALLOWED; takes += 1) await reader.letGo(await takeWaiting(reader));

      expect(await reader.takeNext(LEASE)).toBeUndefined();
      expect(await deadLetters()).toEqual([job]);
    });
  });
};
