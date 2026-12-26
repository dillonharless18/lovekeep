import { MeetingId } from "@kin/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import type { AudioStore, SlotAudio } from "../audio/ports";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { recording } from "../testing/recording";
import { makeAudioSweep } from "./audio-sweep";
import { makeAudioSweepFunction } from "./audio-sweep-function";

const writtenAt = new Date("2026-11-20T17:00:00Z");
const aDayAndAMinuteLater = new Date(writtenAt.getTime() + 24 * 60 * 60_000 + 60_000);
const alexAndSamsMeeting: SlotAudio = { householdId: alexAndSam.id, meetingId: firstMeetingId, slotNumber: 1 };
const jordanAndRileysMeeting: SlotAudio = {
  householdId: jordanAndRiley.id,
  meetingId: MeetingId.parse("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
  slotNumber: 1,
};

const setUp = (breakStore: (store: AudioStore) => Partial<AudioStore> = () => ({})) => {
  const clock = makeFakeClock(writtenAt);
  const fakeStore = makeFakeAudioStore(clock);
  const households = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]);
  const audioStore = { ...fakeStore, ...breakStore(fakeStore) };
  const sweepFunction = makeAudioSweepFunction(makeAudioSweep({ audioStore, householdsRepository: households, clock }));
  const stored = async (audio: SlotAudio, keeping: boolean) => {
    const slot = await fakeStore.uploadSlotFor(audio, new Date(clock.now().getTime() + 15 * 60_000));
    fakeStore.receive(slot, recording);
    const upload = await fakeStore.inspect(audio);
    if (keeping && upload) await fakeStore.keep(audio, upload.version);
  };
  return { clock, households, sweepFunction, stored };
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
    const { clock, households, sweepFunction, stored } = setUp();
    await stored(alexAndSamsMeeting, false);
    await stored(jordanAndRileysMeeting, false);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    await sweepFunction.run();

    expect(vi.mocked(console.log).mock.calls).toEqual([["Audio swept: 1 Households gone, 0 gone with kept audio left"]]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("logs an error line for gone Households that still keep audio", async () => {
    const { clock, households, sweepFunction, stored } = setUp();
    await stored(alexAndSamsMeeting, true);
    await stored(jordanAndRileysMeeting, false);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    await sweepFunction.run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Audio sweep found gone Households with kept audio: 1"]]);
  });

  it("logs a refusal when two Households hold audio and both are gone", async () => {
    const { households, sweepFunction, stored } = setUp();
    await stored(alexAndSamsMeeting, false);
    await stored(jordanAndRileysMeeting, false);
    await households.deleteHousehold(alexAndSam.id);
    await households.deleteHousehold(jordanAndRiley.id);

    await sweepFunction.run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Audio sweep refused: every Household holding audio is gone"]]);
  });

  it("logs only the error's name when the Audio store fails", async () => {
    const { sweepFunction } = setUp(() => ({
      householdsHoldingAudio: () => Promise.reject(new TypeError("getaddrinfo ENOTFOUND kinaudio.blob.core.windows.net")),
    }));

    await sweepFunction.run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Audio sweep failed: TypeError"]]);
  });
});
