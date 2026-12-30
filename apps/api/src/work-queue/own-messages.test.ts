import { describe, expect, it } from "vitest";
import { makeFakeTime } from "../clock/fake-time";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import { makeFakeWorkQueueReader } from "./fake-work-queue-reader";
import { makeOwnMessages } from "./own-messages";
import type { WorkQueueReader } from "./ports";

const job = processMeetingJob(alexAndSam.id, firstMeetingId);
const TERMS = { leaseSeconds: 60, waitSeconds: 0 };

const makeSubject = (change: (reader: WorkQueueReader) => Partial<WorkQueueReader> = () => ({})) => {
  const time = makeFakeTime(new Date("2026-11-20T17:00:00.000Z"));
  const work = makeFakeWorkQueueReader(time, { takesAllowed: 2 });
  const deadLetters = makeFakeWorkQueueReader(time, { takesAllowed: 100 });
  const reports: string[] = [];
  const own = makeOwnMessages({
    queue: { enqueue: async (sent) => work.put(sent) },
    reader: { ...work, ...change(work) },
    deadLetterReader: deadLetters,
    clock: time,
    pause: time.pause,
    report: (line) => reports.push(line),
  });
  return { work, deadLetters, reports, own };
};

describe("the live tests' own messages", () => {
  it("come back as the job that was sent, though each travels under its own Meeting id", async () => {
    const { work, own } = makeSubject();
    await own.enqueue(job);
    await own.enqueue(job);

    expect(new Set([...work.unfinished(), job].map((message) => JSON.stringify(message))).size).toBe(3);
    expect(await own.reader.takeNext(TERMS)).toMatchObject({ message: job });
  });

  it("are the only ones handed out: another run's is deleted and reported", async () => {
    const { work, reports, own } = makeSubject();
    work.put(job);

    expect(await own.reader.takeNext(TERMS)).toBeUndefined();
    expect(work.unfinished()).toEqual([]);
    expect(reports).toEqual(["Deleted a message this test didn't send"]);
  });

  it("aren't handed out again once finished: a repeat is deleted and reported", async () => {
    const { work, reports, own } = makeSubject();
    await own.enqueue(job);
    const [sent] = work.unfinished();
    const held = await own.reader.takeNext(TERMS);
    if (held) await own.reader.finish(held);
    work.put(sent);

    expect(await own.reader.takeNext(TERMS)).toBeUndefined();
    expect(work.unfinished()).toEqual([]);
    expect(reports).toEqual(["Deleted a finished message SQS handed out again"]);
  });

  it("are cleared up whether waiting, held or set aside, and so are another run's", async () => {
    const { work, deadLetters, own } = makeSubject();
    await own.enqueue(job);
    await own.reader.takeNext(TERMS);
    await own.enqueue(job);
    work.put(job);
    deadLetters.put(job);

    await own.clearUp();

    expect([...work.unfinished(), ...work.deadLetters(), ...deadLetters.unfinished()]).toEqual([]);
  });

  it("are cleared up even when a take's answer was lost, so the message is still hidden", async () => {
    let isLost = true;
    const { work, own } = makeSubject((reader) => ({
      takeNext: async (terms) => {
        const held = await reader.takeNext(terms);
        if (isLost) throw new Error("The answer was lost");
        return held;
      },
    }));
    await own.enqueue(job);
    await expect(own.reader.takeNext(TERMS)).rejects.toThrow("The answer was lost");
    isLost = false;

    await own.clearUp();

    expect(work.unfinished()).toEqual([]);
  });

  it("are cleared up even when an extension's answer was lost", async () => {
    const { work, own } = makeSubject((reader) => ({
      keepHolding: async (held, leaseSeconds) => {
        await reader.keepHolding(held, leaseSeconds);
        throw new Error("The answer was lost");
      },
    }));
    await own.enqueue(job);
    const held = await own.reader.takeNext({ leaseSeconds: 1, waitSeconds: 0 });
    if (held) await expect(own.reader.keepHolding(held, 60)).rejects.toThrow("The answer was lost");
    await own.reader.takeNext({ leaseSeconds: 1, waitSeconds: 2 });

    await own.clearUp();

    expect(work.unfinished()).toEqual([]);
  });

  it("are cleared up even when finishing one is refused", async () => {
    let refusals = 1;
    const { work, own } = makeSubject((reader) => ({
      finish: async (held) => {
        refusals -= 1;
        if (refusals === 0) throw new Error("Refused");
        await reader.finish(held);
      },
    }));
    await own.enqueue(job);
    await own.enqueue(job);
    await own.reader.takeNext(TERMS);
    await own.reader.takeNext(TERMS);

    await own.clearUp();

    expect(work.unfinished()).toEqual([]);
  });

  it("are read from the dead-letter queue as the job that was sent, leaving out another run's", async () => {
    const { work, deadLetters, own } = makeSubject();
    await own.enqueue(job);
    deadLetters.put(work.unfinished()[0]);
    deadLetters.put(processMeetingJob(alexAndSam.id, firstMeetingId));

    expect(await own.deadLetters()).toEqual([job]);
    expect(deadLetters.unfinished()).toEqual([]);
  });
});
