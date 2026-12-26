import { MeetingId } from "@kin/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import { alexAndSam } from "../testing/households";
import { firstMeetingId, processMeetingJob } from "../testing/meetings";
import { recordingVersion } from "../testing/recording";
import { makeFakeWorkQueue } from "../work-queue/fake-work-queue";
import type { Job } from "../work-queue/job";
import { PROCESSING_LEASE_MS, processingLease, UNCLAIMED_UPLOAD_RECLAIMED_AFTER_MS, type Meeting } from "./core";
import { makeFakeMeetingsRepository } from "./fake-meetings-repository";
import { makeProcessingReclaim, PROCESSING_RECLAIM_BATCH } from "./processing-reclaim";
import { makeProcessingReclaimFunction } from "./processing-reclaim-function";

const startedAt = new Date("2026-11-20T17:00:00Z");
const longAfterTheUpload = new Date(startedAt.getTime() + UNCLAIMED_UPLOAD_RECLAIMED_AFTER_MS);

const setUp = () => {
  const meetingsRepository = makeFakeMeetingsRepository();
  const clock = makeFakeClock(longAfterTheUpload);
  const ranJobs: Job[] = [];
  const workQueue = makeFakeWorkQueue(async (job) => {
    ranJobs.push(job);
  });
  const reclaim = makeProcessingReclaim({ meetingsRepository, workQueue, clock });
  const uploadedMeeting = async (id: MeetingId = firstMeetingId, at: Date = startedAt) => {
    const meeting: Meeting = { id, householdId: alexAndSam.id, status: "in-progress", startedAt: at };
    await meetingsRepository.add(meeting);
    await meetingsRepository.markUploaded(alexAndSam.id, id, recordingVersion, []);
    return id;
  };
  return { meetingsRepository, ranJobs, workQueue, reclaim, uploadedMeeting };
};

describe("reclaimStalledProcessing", () => {
  it("enqueues again a Meeting whose upload no job claimed, and one a stopped run left processing", async () => {
    const test = setUp();
    const unclaimed = await test.uploadedMeeting();
    const stalled = await test.uploadedMeeting(MeetingId.parse("7d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a"));
    const leaseRunOutByNow = processingLease(new Date(longAfterTheUpload.getTime() - PROCESSING_LEASE_MS));
    await test.meetingsRepository.startProcessing(alexAndSam.id, stalled, leaseRunOutByNow);

    expect(await test.reclaim.reclaimStalledProcessing()).toEqual({ enqueued: 2 });
    expect(test.ranJobs).toEqual([processMeetingJob(alexAndSam.id, unclaimed), processMeetingJob(alexAndSam.id, stalled)]);
  });

  it("leaves a Meeting a run is processing within its lease", async () => {
    const test = setUp();
    const meetingId = await test.uploadedMeeting();
    await test.meetingsRepository.startProcessing(alexAndSam.id, meetingId, processingLease(longAfterTheUpload));

    expect(await test.reclaim.reclaimStalledProcessing()).toEqual({ enqueued: 0 });
    expect(test.ranJobs).toEqual([]);
  });

  it("looks at no more than a batch of Meetings a run", async () => {
    const test = setUp();
    for (let held = 0; held <= PROCESSING_RECLAIM_BATCH; held += 1) await test.uploadedMeeting(MeetingId.parse(crypto.randomUUID()));

    expect(await test.reclaim.reclaimStalledProcessing()).toEqual({ enqueued: PROCESSING_RECLAIM_BATCH });
  });
});

// Spies: the log is the reclaim's only report, and it stays out of the test output.
const spyOnTheLogTheReclaimReportsTo = () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
};

describe("makeProcessingReclaimFunction", () => {
  beforeEach(spyOnTheLogTheReclaimReportsTo);
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs only how many Meetings it enqueued again", async () => {
    const test = setUp();
    await test.uploadedMeeting();

    await makeProcessingReclaimFunction(test.reclaim).run();

    expect(vi.mocked(console.log).mock.calls).toEqual([["Processing reclaimed: 1 Meetings enqueued again"]]);
  });

  it("logs only the error's name when the queue is down", async () => {
    const test = setUp();
    await test.uploadedMeeting();
    test.workQueue.goesDown();

    await makeProcessingReclaimFunction(test.reclaim).run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Processing reclaim failed: Error"]]);
  });
});
