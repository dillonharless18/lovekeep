import { MeetingId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { makeFakeTime } from "../clock/fake-time";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import { makeFakeWorkQueueReader } from "./fake-work-queue-reader";
import type { Job } from "./job";
import { startWorkLoop } from "./work-loop";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const startedAt = new Date("2026-11-20T17:00:00.000Z");

const job = processMeetingJob(alexAndSam.id, firstMeetingId);
const otherJob = processMeetingJob(alexAndSam.id, MeetingId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f"));

type Work = (time: ReturnType<typeof makeFakeTime>, job: Job) => Promise<void>;
const lasting =
  (ms: number): Work =>
  ({ pause }) =>
    pause(ms);
const failing: Work = async () => {
  throw new TypeError(`no transcript for ${firstMeetingId}`);
};

const startLoop = (work: Work = async () => {}) => {
  const time = makeFakeTime(startedAt);
  const reader = makeFakeWorkQueueReader(time, { takesAllowed: 5 });
  const ran: Job[] = [];
  const lines: string[] = [];
  const stop = startWorkLoop({
    reader,
    clock: time,
    pause: time.pause,
    log: (line) => lines.push(line),
    runJob: (next) => {
      ran.push(next);
      return work(time, next);
    },
  });
  const secondsToStop = async () => {
    const askedAt = time.now().getTime();
    await stop();
    return (time.now().getTime() - askedAt) / SECOND;
  };
  return { time, reader, ran, lines, stop, secondsToStop };
};

describe("the work loop", () => {
  it("runs each queued job once and finishes it", async () => {
    const { time, reader, ran, lines, stop } = startLoop();
    reader.put(job);
    await time.pause(MINUTE);
    reader.put(otherJob);
    await time.pause(MINUTE);
    await stop();

    expect(ran).toEqual([job, otherJob]);
    expect(reader.unfinished()).toEqual([]);
    expect(lines).toEqual([]);
  });

  it("tries a failed job again after its lease until the queue sets it aside, logging only the error's name", async () => {
    const { time, reader, ran, lines, stop } = startLoop(failing);
    reader.put(job);
    await time.pause(4 * MINUTE);
    expect(ran).toHaveLength(1);
    await time.pause(30 * MINUTE);
    await stop();

    expect(ran).toHaveLength(5);
    expect(reader.deadLetters()).toEqual([job]);
    expect(new Set(lines)).toEqual(new Set(["Job failed: TypeError"]));
  });

  it("leaves a message that isn't a job to be set aside, and runs the next one", async () => {
    const { time, reader, ran, stop } = startLoop();
    reader.put("process-meeting");
    reader.put(job);
    await time.pause(30 * MINUTE);
    await stop();

    expect(ran).toEqual([job]);
    expect(reader.deadLetters()).toEqual(["process-meeting"]);
  });

  it("holds a job's message for as long as it runs, well past the first lease", async () => {
    const { time, reader, ran, stop } = startLoop(lasting(40 * MINUTE));
    reader.put(job);
    await time.pause(39 * MINUTE);
    expect(await reader.takeNext({ leaseSeconds: 1, waitSeconds: 0 })).toBeUndefined();
    await time.pause(2 * MINUTE);
    await stop();

    expect(ran).toEqual([job]);
    expect(reader.unfinished()).toEqual([]);
  });

  it("asks again when extending a lease is rejected, and keeps the message once it's accepted", async () => {
    const { time, reader, ran, lines, stop } = startLoop(lasting(20 * MINUTE));
    reader.breaks("keepHolding");
    reader.put(job);
    await time.pause(3 * MINUTE);
    reader.breaks();
    await time.pause(20 * MINUTE);
    await stop();

    expect(ran).toEqual([job]);
    expect(reader.unfinished()).toEqual([]);
    expect(lines).toEqual(["Work queue failed: RangeError"]);
  });

  it("doesn't finish a message whose lease was lost, and carries on", async () => {
    const { time, reader, ran, lines, stop } = startLoop(({ pause }) => pause(ran.length === 1 ? 6 * MINUTE : 0));
    reader.breaks("keepHolding");
    reader.put(job);
    await time.pause(7 * MINUTE);
    await stop();

    expect(ran).toEqual([job, job]);
    expect(lines).toContain("Job done after its lease ran out");
    expect(reader.unfinished()).toEqual([]);
  });

  it("counts a lease from when it asked, so a late answer doesn't stretch it", async () => {
    const { time, reader, lines, stop } = startLoop(lasting(4 * MINUTE + 45 * SECOND));
    reader.answersLate(30);
    reader.breaks("keepHolding");
    reader.put(job);
    await time.pause(5 * MINUTE + 20 * SECOND);
    await stop();

    expect(lines).toContain("Job done after its lease ran out");
    expect(reader.unfinished()).toEqual([job]);
  });

  it("counts an extended lease from when it asked, so a late answer doesn't stretch it", async () => {
    const { time, reader, lines, stop } = startLoop(lasting(7 * MINUTE + 15 * SECOND));
    reader.answersLate(30);
    reader.put(job);
    await time.pause(4 * MINUTE);
    reader.breaks("keepHolding");
    await time.pause(4 * MINUTE);
    await stop();

    expect(lines).toContain("Job done after its lease ran out");
    expect(reader.unfinished()).toEqual([job]);
  });

  it("gives up on a job that never ends, and runs the next one", async () => {
    const { time, reader, ran, lines, stop } = startLoop((_, { meetingId }) =>
      meetingId === job.meetingId ? new Promise(() => {}) : Promise.resolve(),
    );
    reader.put(job);
    reader.put(otherJob);
    await time.pause(61 * MINUTE);
    await stop();

    expect(ran).toEqual([job, otherJob]);
    expect(lines).toEqual(["Job left: it ran too long"]);
    expect(reader.unfinished()).toEqual([job]);
  });

  it("carries on when finishing is rejected, and runs the job again after its lease", async () => {
    const { time, reader, ran, stop } = startLoop();
    reader.breaks("finish");
    reader.put(job);
    await time.pause(MINUTE);
    reader.breaks();
    await time.pause(5 * MINUTE);
    await stop();

    expect(ran).toEqual([job, job]);
    expect(reader.unfinished()).toEqual([]);
  });

  it("runs both copies of a job delivered twice, and finishes both", async () => {
    const { time, reader, ran, stop } = startLoop();
    reader.put(job);
    reader.put(job);
    await time.pause(MINUTE);
    await stop();

    expect(ran).toEqual([job, job]);
    expect(reader.unfinished()).toEqual([]);
  });

  it("backs off while the queue can't be read, and runs what's waiting once it can", async () => {
    const { time, reader, ran, lines, stop } = startLoop();
    reader.breaks("takeNext");
    reader.put(job);
    await time.pause(10 * MINUTE);
    expect(lines.length).toBeLessThan(20);
    expect(new Set(lines)).toEqual(new Set(["Work queue failed: RangeError"]));
    reader.breaks();
    await time.pause(MINUTE);
    await stop();

    expect(ran).toEqual([job]);
  });
});

describe("stopping the work loop", () => {
  it("lets an empty poll end, then takes nothing more", async () => {
    const { time, reader, ran, secondsToStop } = startLoop();
    await time.pause(MINUTE + 3 * SECOND);

    expect(await secondsToStop()).toBeLessThanOrEqual(10);
    reader.put(job);
    await time.pause(MINUTE);
    expect(ran).toEqual([]);
  });

  it("stops at once while it's backing off", async () => {
    const { time, reader, secondsToStop } = startLoop();
    await time.pause(5 * SECOND);
    reader.breaks("takeNext");
    await time.pause(5 * MINUTE);

    expect(await secondsToStop()).toBe(0);
  });

  it("lets go of a message its last poll brings, for another reader to take at once", async () => {
    const { time, reader, ran, stop } = startLoop();
    await time.pause(MINUTE + SECOND);
    const stopped = stop();
    reader.put(job);
    await stopped;

    expect(ran).toEqual([]);
    expect(await reader.takeNext({ leaseSeconds: 1, waitSeconds: 0 })).toMatchObject({ message: job });
  });

  it("still stops when letting go is rejected", async () => {
    const { time, reader, ran, lines, stop } = startLoop();
    await time.pause(MINUTE + SECOND);
    reader.breaks("letGo");
    const stopped = stop();
    reader.put(job);
    await stopped;

    expect(ran).toEqual([]);
    expect(lines).toEqual(["Work queue failed: RangeError"]);
  });

  it("finishes a running job that ends soon after", async () => {
    const { time, reader, secondsToStop } = startLoop(lasting(MINUTE));
    reader.put(job);
    await time.pause(55 * SECOND);

    expect(await secondsToStop()).toBeLessThan(10);
    expect(reader.unfinished()).toEqual([]);
  });

  it("leaves a job that runs on, whose message comes back once its lease ends", async () => {
    const { time, reader, lines, secondsToStop } = startLoop(lasting(30 * MINUTE));
    reader.put(job);
    await time.pause(MINUTE);

    expect(await secondsToStop()).toBe(15);
    expect(lines).toEqual(["Job left unfinished to stop"]);
    await time.pause(5 * MINUTE);
    expect(await reader.takeNext({ leaseSeconds: 1, waitSeconds: 0 })).toMatchObject({ message: job });
  });
});
