import type { HouseholdId } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { alexAndSam, alexId, jordanAndRiley } from "../testing/households";
import { storeFailed } from "../testing/meetings";
import { recording } from "../testing/recording";
import { aDayAndAMinuteLater, alexAndSamsMeeting, jordanAndRileysMeeting, setUpAudioSweep as setUp, taylorAndMorgansMeeting } from "./audio-sweep-subject";

describe("sweepUnusedAudio, for Households that are gone", () => {
  it("deletes the uploads of a Household gone for a day, such as a slot recreated during its deletion, and keeps the rest", async () => {
    const { clock, audioStore, households, sweep, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    const report = await sweep.sweepUnusedAudio();

    expect(report).toEqual({ kind: "swept", swept: 1, meetingsCleared: 0, goneWithKeptAudio: 0, unmatched: 0, failed: 0 });
    expect(await audioStore.householdsHoldingAudio()).toEqual([jordanAndRiley.id]);
  });

  it("leaves a gone Household's uploads written within the day", async () => {
    const { audioStore, households, sweep, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    await households.deleteHousehold(alexAndSam.id);

    expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "swept", swept: 0, meetingsCleared: 0, goneWithKeptAudio: 0, unmatched: 0, failed: 0 });
    expect(audioStore.uploadOf(alexAndSamsMeeting)).toBeDefined();
  });

  it("leaves a gone Household's audio when one of its uploads was written within the day, however old the rest", async () => {
    const { clock, audioStore, households, sweep, uploaded } = setUp();
    const newer = { ...alexAndSamsMeeting, meetingId: taylorAndMorgansMeeting.meetingId };
    await uploaded(alexAndSamsMeeting);
    clock.set(aDayAndAMinuteLater);
    await uploaded(newer);
    await households.deleteHousehold(alexAndSam.id);

    expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "swept", swept: 0, meetingsCleared: 0, goneWithKeptAudio: 0, unmatched: 0, failed: 0 });
    expect(audioStore.uploadOf(newer)).toBeDefined();
  });

  it("leaves the kept audio of a Household that's gone, and counts it", async () => {
    const { clock, audioStore, households, sweep, kept, uploaded } = setUp();
    await kept(alexAndSamsMeeting);
    await uploaded(jordanAndRileysMeeting);
    await households.deleteHousehold(alexAndSam.id);
    clock.set(aDayAndAMinuteLater);

    expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "swept", swept: 0, meetingsCleared: 0, goneWithKeptAudio: 1, unmatched: 0, failed: 0 });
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

      expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "swept", swept: 1, meetingsCleared: 0, goneWithKeptAudio: 0, unmatched: 0, failed: 1 });
      expect(await audioStore.householdsHoldingAudio()).toEqual([alexAndSam.id, taylorAndMorgansMeeting.householdId]);
    },
  );
});

describe("sweepUnusedAudio, for Meetings of Households still here", () => {
  const twoDaysLater = new Date("2026-11-22T17:00:00Z");
  const holding = async (...breaking: Parameters<typeof setUp>) => {
    const test = setUp(...breaking);
    for (const audio of [alexAndSamsMeeting, jordanAndRileysMeeting, taylorAndMorgansMeeting]) await test.kept(audio);
    test.clock.set(twoDaysLater);
    return test;
  };
  const failingForAlexAndSam = <Rest extends readonly unknown[], Answer>(work: (householdId: HouseholdId, ...rest: Rest) => Promise<Answer>) =>
    async (householdId: HouseholdId, ...rest: Rest) => {
      if (householdId === alexAndSam.id) throw new Error("Failed for Alex and Sam");
      return work(householdId, ...rest);
    };

  it("deletes audio that reached storage after its Meeting was summarized", async () => {
    const { audioStore, meetings, sweep, uploaded } = setUp();
    await uploaded(alexAndSamsMeeting);
    const { householdId, meetingId } = alexAndSamsMeeting;
    const lease = { now: twoDaysLater, until: twoDaysLater };
    await meetings.markUploaded(householdId, meetingId, 1, []);
    await meetings.startProcessing(householdId, meetingId, lease);
    await meetings.endProcessing(householdId, meetingId, lease, { status: "summarized" });

    expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "swept", swept: 0, meetingsCleared: 1, goneWithKeptAudio: 0, unmatched: 0, failed: 0 });
    expect(audioStore.uploadOf(alexAndSamsMeeting)).toBeUndefined();
  });

  it("deletes an accepted Meeting's spare upload and earlier copy, leaving the audio a retry needs", async () => {
    const { audioStore, meetings, sweep, kept, uploaded } = setUp();
    await kept(alexAndSamsMeeting);
    await storeFailed(meetings, { householdId: alexAndSam.id, id: alexAndSamsMeeting.meetingId });
    const accepted = { ...alexAndSamsMeeting, slotNumber: 2 };
    await kept(accepted);
    await uploaded(accepted);

    expect(await sweep.sweepUnusedAudio()).toMatchObject({ meetingsCleared: 1, failed: 0 });
    expect((await audioStore.audioHeldFor(alexAndSam.id))?.audio).toEqual([{ meetingId: accepted.meetingId, slotNumber: 2, isKept: true }]);
    expect(await sweep.sweepUnusedAudio()).toMatchObject({ meetingsCleared: 0, failed: 0 });
  });

  it.each<{ what: string; breaking: Parameters<typeof setUp>; counted: { unmatched: number; failed: number } }>([
    { what: "its audio can't be listed", breaking: [(store) => ({ audioHeldFor: failingForAlexAndSam(store.audioHeldFor) })], counted: { unmatched: 0, failed: 1 } },
    { what: "its Meeting can't be read", breaking: [undefined, (meetings) => ({ find: failingForAlexAndSam(meetings.find) })], counted: { unmatched: 0, failed: 1 } },
    { what: "its Meeting isn't stored", breaking: [undefined, ({ find }) => ({ find: async (householdId, meetingId) => (householdId === alexAndSam.id ? undefined : find(householdId, meetingId)) })], counted: { unmatched: 1, failed: 0 } },
  ])("clears the other Households' audio when $what, and counts it", async ({ breaking, counted }) => {
    const { audioStore, sweep } = await holding(...breaking);

    expect(await sweep.sweepUnusedAudio()).toEqual({ kind: "swept", swept: 0, meetingsCleared: 2, goneWithKeptAudio: 0, ...counted });
    expect(audioStore.keptAudioOf(alexAndSamsMeeting)).toEqual(recording);
    expect(audioStore.keptAudioOf(jordanAndRileysMeeting)).toBeUndefined();
    expect(audioStore.keptAudioOf(taylorAndMorgansMeeting)).toBeUndefined();
  });

  it("counts audio whose name can't be read, and still clears its Household's Meetings", async () => {
    const { sweep } = await holding((store) => ({
      audioHeldFor: async (householdId) => {
        const held = await store.audioHeldFor(householdId);
        return held && householdId === alexAndSam.id ? { ...held, unreadable: 2 } : held;
      },
    }));

    expect(await sweep.sweepUnusedAudio()).toMatchObject({ meetingsCleared: 3, unmatched: 2, failed: 0 });
  });

  it("clears a Household's other Meetings when deleting one's audio fails, and that one on the next run", async () => {
    let isFailing = true;
    const { audioStore, meetings, sweep, uploaded, clock } = setUp((store) => ({
      delete: async (audio) => {
        if (isFailing && audio.meetingId === alexAndSamsMeeting.meetingId) throw new Error("The Audio store is unreachable");
        return store.delete(audio);
      },
    }));
    const another = { ...alexAndSamsMeeting, meetingId: taylorAndMorgansMeeting.meetingId };
    await uploaded(alexAndSamsMeeting);
    await meetings.addConsent(alexAndSam.id, alexAndSamsMeeting.meetingId, { givenAt: clock.now(), recordingMemberId: alexId, members: [] });
    await meetings.end(alexAndSam.id, alexAndSamsMeeting.meetingId, twoDaysLater);
    expect((await meetings.discardRecording(alexAndSam.id, alexAndSamsMeeting.meetingId, 1)).ok).toBe(true);
    await uploaded(another);
    clock.set(twoDaysLater);

    expect(await sweep.sweepUnusedAudio()).toMatchObject({ meetingsCleared: 1, failed: 1 });
    expect(audioStore.uploadOf(another)).toBeUndefined();
    isFailing = false;
    expect(await sweep.sweepUnusedAudio()).toMatchObject({ meetingsCleared: 1, failed: 0 });
    expect(audioStore.uploadOf(alexAndSamsMeeting)).toBeUndefined();
  });
});
