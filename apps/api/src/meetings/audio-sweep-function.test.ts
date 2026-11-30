import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioStore } from "../audio/ports";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import type { Identity } from "../sessions/core";
import { alexAndSam, alexIdentity as alex, jordanAndRiley, jordanIdentity as jordan } from "../testing/households";
import { makeIdleWorkQueue } from "../work-queue/fake-work-queue";
import { makeAudioSweepFunction } from "./audio-sweep-function";
import { makeFakeMeetingsRepository } from "./fake-meetings-repository";
import { makeMeetings } from "./shell";

const now = new Date("2026-11-20T17:00:00Z");

const meetingsOver = (audioStore: AudioStore) => {
  const households = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]);
  const clock = makeFakeClock(now);
  const meetings = makeMeetings({
    householdsRepository: households,
    meetingsRepository: makeFakeMeetingsRepository(),
    audioStore,
    workQueue: makeIdleWorkQueue(),
    idGenerator: makeFakeIdGenerator(),
    clock,
  });
  return { households, meetings };
};

const slotFor = async (meetings: ReturnType<typeof makeMeetings>, identity: Identity) => {
  const started = await meetings.startUnscheduledMeetingFor(identity);
  if (!started.ok) throw new Error(started.error);
  await meetings.recordConsentFor(identity, started.value.meeting.id);
  await meetings.requestUploadSlotFor(identity, started.value.meeting.id);
};

// Spies: the log is the sweep's only report, and it stays out of the test output.
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("makeAudioSweepFunction", () => {
  it("logs only how many Households' audio it swept and how many gone ones keep audio", async () => {
    const { households, meetings } = meetingsOver(makeFakeAudioStore(makeFakeClock(now)));
    await slotFor(meetings, alex);
    await slotFor(meetings, jordan);
    await households.deleteHousehold(alexAndSam.id);

    await makeAudioSweepFunction(meetings).run();

    expect(vi.mocked(console.log).mock.calls).toEqual([["Audio swept: 1 Households gone, 0 gone with kept audio left"]]);
  });

  it("logs a refusal when every Household holding audio is gone", async () => {
    const { households, meetings } = meetingsOver(makeFakeAudioStore(makeFakeClock(now)));
    await slotFor(meetings, jordan);
    await households.deleteHousehold(jordanAndRiley.id);

    await makeAudioSweepFunction(meetings).run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Audio sweep refused: every Household holding audio is gone"]]);
  });

  it("logs only the error's name when the Audio store fails", async () => {
    const failing: AudioStore = {
      ...makeFakeAudioStore(makeFakeClock(now)),
      householdsHoldingAudio: () => Promise.reject(new TypeError("getaddrinfo ENOTFOUND kinaudio.blob.core.windows.net")),
    };
    const { meetings } = meetingsOver(failing);

    await makeAudioSweepFunction(meetings).run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Audio sweep failed: TypeError"]]);
  });
});
