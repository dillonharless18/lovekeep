import { describe, expect, it } from "vitest";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { recording } from "../testing/recording";
import { aDayAndAMinuteLater, alexAndSamsMeeting, jordanAndRileysMeeting, setUpAudioSweep as setUp } from "./audio-sweep-subject";

describe("sweepAudioWithoutHousehold", () => {
  it("deletes the uploads of a Household gone for a day, such as a slot recreated during its deletion, and keeps the rest", async () => {
    const { clock, audioStore, households, sweep, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    const report = await sweep.sweepAudioWithoutHousehold();

    expect(report).toEqual({ kind: "swept", swept: 1, goneWithKeptAudio: 0 });
    expect((await audioStore.householdsHoldingAudio()).map(({ householdId }) => householdId)).toEqual([jordanAndRiley.id]);
  });

  it("leaves a gone Household's uploads written within the day", async () => {
    const { audioStore, households, sweep, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    await households.deleteHousehold(alexAndSam.id);

    expect(await sweep.sweepAudioWithoutHousehold()).toEqual({ kind: "swept", swept: 0, goneWithKeptAudio: 0 });
    expect(audioStore.uploadOf(alexAndSamsMeeting)).toBeDefined();
  });

  it("leaves the kept audio of a Household that's gone, and counts it", async () => {
    const { clock, audioStore, households, sweep, kept, uploaded } = setUp();
    await kept(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    expect(await sweep.sweepAudioWithoutHousehold()).toEqual({ kind: "swept", swept: 0, goneWithKeptAudio: 1 });
    expect(audioStore.keptAudioOf(alexAndSamsMeeting)).toEqual(recording);
  });

  it("refuses to sweep, deleting nothing, when two Households hold audio and both are gone", async () => {
    const { clock, audioStore, households, sweep, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    await households.deleteHousehold(jordanAndRiley.id);
    clock.set(aDayAndAMinuteLater);

    expect(await sweep.sweepAudioWithoutHousehold()).toEqual({ kind: "refused", reason: "every-household-gone" });
    expect(audioStore.uploadOf(alexAndSamsMeeting)).toBeDefined();
  });
});
