import { HouseholdId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeTime } from "../clock/fake-time";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import type { HeldMessage } from "./core";
import { makeFakeWorkQueueReader } from "./fake-work-queue-reader";
import { makeLiveTestMessages } from "./live-test-messages";
import type { WorkQueueReader } from "./ports";

const otherHouseholdId = HouseholdId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f");
const job = processMeetingJob(alexAndSam.id, firstMeetingId);
const TERMS = { leaseSeconds: 60, waitSeconds: 0 };
const NOT_SENT = "Deleted a message this test didn't send";

type Change = (reader: WorkQueueReader, pause: (ms: number) => Promise<void>) => Partial<WorkQueueReader>;

const makeSubject = ({ work: changeWork, deadLetters: changeDeadLetters }: { readonly work?: Change; readonly deadLetters?: Change } = {}) => {
  const time = makeFakeTime(new Date("2026-11-20T17:00:00.000Z"));
  const work = makeFakeWorkQueueReader(time, { takesAllowed: 100 });
  const deadLetters = makeFakeWorkQueueReader(time, { takesAllowed: 100 });
  const reports: string[] = [];
  const own = makeLiveTestMessages({
    queue: { enqueue: async (sent) => work.put(sent) },
    reader: { ...work, ...changeWork?.(work, time.pause) },
    deadLetterReader: { ...deadLetters, ...changeDeadLetters?.(deadLetters, time.pause) },
    clock: time,
    pause: time.pause,
    report: (line) => reports.push(line),
  });
  const left = () => [...work.unfinished(), ...deadLetters.unfinished()];
  const secondsToClearUp = async () => {
    const startedAt = time.now().getTime();
    await own.clearUp();
    return (time.now().getTime() - startedAt) / 1_000;
  };
  return { time, work, deadLetters, reports, own, left, secondsToClearUp };
};

const takingFailsOnce: Change = (reader) => {
  let takes = 0;
  return {
    takeNext: async (terms) => {
      takes += 1;
      const held = await reader.takeNext(terms);
      if (takes === 1) throw new Error("The answer was lost");
      return held;
    },
  };
};

const finishingFailsOnce: Change = (reader) => {
  let finishes = 0;
  return {
    finish: async (held) => {
      finishes += 1;
      if (finishes === 1) throw new Error("Refused");
      await reader.finish(held);
    },
  };
};

const wronglyEmptyOnce: Change = (reader) => {
  let takes = 0;
  return {
    takeNext: async (terms) => {
      takes += 1;
      return takes === 1 ? undefined : reader.takeNext(terms);
    },
  };
};

const forAnotherHousehold: Change = (reader) => ({
  takeNext: async (terms) => {
    const held = await reader.takeNext(terms);
    return held && { ...held, message: Object.assign({}, held.message, { householdId: otherHouseholdId }) };
  },
});

const neverRunningOut: Change = (_, pause) => ({
  takeNext: async (): Promise<HeldMessage> => {
    await pause(1_000);
    return { message: job, receipt: "another-run" };
  },
});

describe("the live tests' messages", () => {
  it("come back as the job that was sent, though each travels under its own Meeting id", async () => {
    const { work, own } = makeSubject();
    await own.enqueue(job);
    await own.enqueue(job);

    expect(new Set([...work.unfinished(), job].map((message) => JSON.stringify(message))).size).toBe(3);
    expect(await own.reader.takeNext(TERMS)).toMatchObject({ message: job });
  });

  it("come back from either queue with whatever Household the queue hands out", async () => {
    const { work, deadLetters, own } = makeSubject({ work: forAnotherHousehold, deadLetters: forAnotherHousehold });
    await own.enqueue(job);
    deadLetters.put(work.unfinished()[0]);

    expect(await own.reader.takeNext(TERMS)).toMatchObject({ message: { ...job, householdId: otherHouseholdId } });
    expect(await own.deadLetters()).toEqual([{ ...job, householdId: otherHouseholdId }]);
  });

  it("are the only ones handed out: another run's is deleted and reported", async () => {
    const { work, reports, own } = makeSubject();
    work.put(job);

    expect(await own.reader.takeNext(TERMS)).toBeUndefined();
    expect(work.unfinished()).toEqual([]);
    expect(reports).toEqual([NOT_SENT]);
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

  it("are read from the dead-letter queue as the job that was sent, with another run's reported and left out", async () => {
    const { work, deadLetters, reports, own } = makeSubject();
    await own.enqueue(job);
    deadLetters.put(work.unfinished()[0]);
    deadLetters.put(job);

    expect(await own.deadLetters()).toEqual([job]);
    expect(deadLetters.unfinished()).toEqual([]);
    expect(reports).toEqual([NOT_SENT]);
  });

  it("are read from the dead-letter queue however late they arrive, one after another", async () => {
    const { time, work, deadLetters, own } = makeSubject();
    await own.enqueue(job);
    await own.enqueue(job);
    const [first, second] = work.unfinished();

    const reading = own.deadLetters();
    await time.pause(3_500);
    deadLetters.put(first);
    await time.pause(4_000);
    deadLetters.put(second);

    expect(await reading).toEqual([job, job]);
  });

  it("are still read when one message from another run arrives late", async () => {
    const { time, deadLetters, reports, own } = makeSubject();

    const reading = own.deadLetters();
    await time.pause(3_500);
    deadLetters.put(job);

    expect(await reading).toEqual([]);
    expect(reports).toEqual([NOT_SENT]);
  });

  it("stop being taken when another run's keep arriving", async () => {
    const { own } = makeSubject({ work: neverRunningOut });

    await expect(own.reader.takeNext(TERMS)).rejects.toThrow("Other messages keep arriving");
  });
});

describe("clearing up after a live test", () => {
  it("deletes its messages whether waiting, held or set aside, and another run's, which it reports", async () => {
    const { work, deadLetters, reports, own, left } = makeSubject();
    await own.enqueue(job);
    deadLetters.put(work.unfinished()[0]);
    await own.reader.takeNext(TERMS);
    await own.enqueue(job);
    work.put(job);
    deadLetters.put(job);

    await own.clearUp();

    expect(left()).toEqual([]);
    expect(reports.filter((line) => line === NOT_SENT)).toHaveLength(2);
  });

  it("doesn't trust one empty answer from either queue", async () => {
    const { work, deadLetters, own, left } = makeSubject({ work: wronglyEmptyOnce, deadLetters: wronglyEmptyOnce });
    work.put(job);
    deadLetters.put(job);

    await own.clearUp();

    expect(left()).toEqual([]);
  });

  it("waits for a message hidden by a take whose answer was lost", async () => {
    const { own, left } = makeSubject({ work: takingFailsOnce });
    await own.enqueue(job);
    await expect(own.reader.takeNext(TERMS)).rejects.toThrow("The answer was lost");

    await own.clearUp();

    expect(left()).toEqual([]);
  });

  it("waits for a message hidden by an extension whose answer was lost", async () => {
    const { own, left } = makeSubject({
      work: (reader) => ({
        keepHolding: async (held, leaseSeconds) => {
          await reader.keepHolding(held, leaseSeconds);
          throw new Error("The answer was lost");
        },
      }),
    });
    await own.enqueue(job);
    const held = await own.reader.takeNext({ leaseSeconds: 1, waitSeconds: 0 });
    if (held) await expect(own.reader.keepHolding(held, 60)).rejects.toThrow("The answer was lost");
    await own.reader.takeNext({ leaseSeconds: 1, waitSeconds: 2 });

    await own.clearUp();

    expect(left()).toEqual([]);
  });

  it("waits for another run's message that a take couldn't delete", async () => {
    const { work, own, left } = makeSubject({ work: finishingFailsOnce });
    work.put(job);
    await expect(own.reader.takeNext(TERMS)).rejects.toThrow("Refused");

    await own.clearUp();

    expect(left()).toEqual([]);
  });

  it("deletes every message it holds, though finishing the first is refused", async () => {
    const { own, left } = makeSubject({ work: finishingFailsOnce });
    await own.enqueue(job);
    await own.enqueue(job);
    await own.reader.takeNext(TERMS);
    await own.reader.takeNext(TERMS);

    await own.clearUp();

    expect(left()).toEqual([]);
  });

  it.each([
    ["taking from the work queue", { work: takingFailsOnce }],
    ["finishing on the work queue", { work: finishingFailsOnce }],
    ["taking from the dead-letter queue", { deadLetters: takingFailsOnce }],
    ["finishing on the dead-letter queue", { deadLetters: finishingFailsOnce }],
  ])("empties both queues once more when %s fails", async (_, changes) => {
    const { work, deadLetters, left, secondsToClearUp } = makeSubject(changes);
    work.put(job);
    deadLetters.put(job);

    expect(await secondsToClearUp()).toBeLessThan(40);
    expect(left()).toEqual([]);
  });

  it("gives up on a work queue that other messages keep reaching, but still empties the dead-letter queue", async () => {
    const { deadLetters, own } = makeSubject({ work: neverRunningOut });
    deadLetters.put(job);

    await expect(own.clearUp()).rejects.toThrow("Other messages keep arriving");

    expect(deadLetters.unfinished()).toEqual([]);
  });
});
