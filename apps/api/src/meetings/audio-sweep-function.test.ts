import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { makeAudioSweepFunction } from "./audio-sweep-function";
import { aDayAndAMinuteLater, alexAndSamsMeeting, jordanAndRileysMeeting, setUpAudioSweep } from "./audio-sweep-subject";

const setUp = (...breaking: Parameters<typeof setUpAudioSweep>) => {
  const subject = setUpAudioSweep(...breaking);
  return { ...subject, sweepFunction: makeAudioSweepFunction(subject.sweep) };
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
    const { clock, households, sweepFunction, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    await sweepFunction.run();

    expect(vi.mocked(console.log).mock.calls).toEqual([["Audio swept: 1 Households gone, 0 gone with kept audio left, 0 Meetings cleared of unused audio"]]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("logs an error line for gone Households that still keep audio", async () => {
    const { clock, households, sweepFunction, kept, uploaded } = setUp();
    await kept(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    await sweepFunction.run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Audio sweep found gone Households with kept audio: 1"]]);
  });

  it("logs a refusal when two Households hold audio and both are gone", async () => {
    const { households, sweepFunction, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    await households.deleteHousehold(jordanAndRiley.id);

    await sweepFunction.run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Audio sweep refused: every Household holding audio is gone"]]);
  });

  it("logs only how many Households it failed on, without what failed", async () => {
    const { clock, households, sweepFunction, uploaded } = setUp(() => ({
      deleteFor: (householdId) => Promise.reject(new Error(`No container for ${householdId}`)),
    }));
    await uploaded(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    await sweepFunction.run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Audio sweep failures left for the next run: 1"]]);
  });

  it("logs only how much audio it can't match to a Meeting, without whose", async () => {
    const { sweepFunction, uploaded } = setUp(undefined, () => ({ find: async () => undefined }));
    await uploaded(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);

    await sweepFunction.run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Audio sweep found audio it can't match to a Meeting: 2"]]);
  });

  it("logs only the error's name when the Audio store fails", async () => {
    const { sweepFunction } = setUp(() => ({
      householdsHoldingAudio: () => Promise.reject(new TypeError("getaddrinfo ENOTFOUND lovekeepaudio.blob.core.windows.net")),
    }));

    await sweepFunction.run();

    expect(vi.mocked(console.error).mock.calls).toEqual([["Audio sweep failed: TypeError"]]);
  });
});
