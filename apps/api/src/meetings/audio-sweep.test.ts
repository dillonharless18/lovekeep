import type { HouseholdId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { recording } from "../testing/recording";
import { aDayAndAMinuteLater, alexAndSamsMeeting, jordanAndRileysMeeting, setUpAudioSweep as setUp, taylorAndMorgansMeeting } from "./audio-sweep-subject";

describe("sweepUnusedAudio", () => {
  it("deletes the uploads of a Household gone for a day, such as a slot recreated during its deletion, and keeps the rest", async () => {
    const { clock, audioStore, households, sweep, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    const report = await sweep.sweepUnusedAudio();

    expect(report).toEqual({ kind: "swept", swept: 1, goneWithKeptAudio: 0, failed: 0 });
    expect(await audioStore.householdsHoldingAudio()).toEqual([jordanAndRiley.id]);
  });

  it("leaves a gone Household's uploads written within the day", async () => {
    const { audioStore, households, sweep, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    await households.deleteHousehold(alexAndSam.id);

    expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "swept", swept: 0, goneWithKeptAudio: 0, failed: 0 });
    expect(audioStore.uploadOf(alexAndSamsMeeting)).toBeDefined();
  });

  it("leaves a gone Household's audio when one of its uploads was written within the day, however old the rest", async () => {
    const { clock, audioStore, households, sweep, uploaded } = setUp();
    const newer = { ...alexAndSamsMeeting, meetingId: taylorAndMorgansMeeting.meetingId };
    await uploaded(alexAndSamsMeeting);
    clock.set(aDayAndAMinuteLater);
    await uploaded(newer);
    await households.deleteHousehold(alexAndSam.id);

    expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "swept", swept: 0, goneWithKeptAudio: 0, failed: 0 });
    expect(audioStore.uploadOf(newer)).toBeDefined();
  });

  it("leaves the kept audio of a Household that's gone, and counts it", async () => {
    const { clock, audioStore, households, sweep, kept, uploaded } = setUp();
    await kept(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "swept", swept: 0, goneWithKeptAudio: 1, failed: 0 });
    expect(audioStore.keptAudioOf(alexAndSamsMeeting)).toEqual(recording);
  });

  it("refuses to sweep, deleting nothing, when two Households hold audio and both are gone", async () => {
    const { clock, audioStore, households, sweep, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    await households.deleteHousehold(jordanAndRiley.id);
    clock.set(aDayAndAMinuteLater);

    expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "refused", reason: "every-household-gone" });
    expect(audioStore.uploadOf(alexAndSamsMeeting)).toBeDefined();
  });

  it.each(["audioHeldFor", "deleteFor"] as const)(
    "still sweeps the other Households when the Audio store's %s fails for one, and counts it",
    async (operation) => {
      const { clock, audioStore, households, sweep, uploaded } = setUp((store) => ({
        [operation]: async (householdId: HouseholdId) => {
          if (householdId === alexAndSam.id) throw new Error("The Audio store is unreachable");
          return store[operation](householdId);
        },
      }));
      await uploaded(alexAndSamsMeeting);
      await uploaded(jordanAndRileysMeeting);
      await uploaded(taylorAndMorgansMeeting);
      await households.deleteHousehold(alexAndSam.id);
      await households.deleteHousehold(jordanAndRiley.id);
      clock.set(aDayAndAMinuteLater);

      expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "swept", swept: 1, goneWithKeptAudio: 0, failed: 1 });
      expect(await audioStore.householdsHoldingAudio()).toEqual([alexAndSam.id, taylorAndMorgansMeeting.householdId]);
    },
  );
});
