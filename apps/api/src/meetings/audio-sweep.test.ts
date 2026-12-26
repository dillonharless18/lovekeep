import { MeetingId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import type { SlotAudio } from "../audio/ports";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { recording } from "../testing/recording";
import { makeAudioSweep } from "./audio-sweep";

const writtenAt = new Date("2026-11-20T17:00:00Z");
const aDayAndAMinuteLater = new Date(writtenAt.getTime() + 24 * 60 * 60_000 + 60_000);
const alexAndSamsMeeting: SlotAudio = { householdId: alexAndSam.id, meetingId: firstMeetingId, slotNumber: 1 };
const jordanAndRileysMeeting: SlotAudio = {
  householdId: jordanAndRiley.id,
  meetingId: MeetingId.parse("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
  slotNumber: 1,
};

const setUp = () => {
  const clock = makeFakeClock(writtenAt);
  const audioStore = makeFakeAudioStore(clock);
  const households = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]);
  const sweep = makeAudioSweep({ audioStore, householdsRepository: households, clock });
  const uploaded = async (audio: SlotAudio) => {
    const slot = await audioStore.uploadSlotFor(audio, new Date(clock.now().getTime() + 15 * 60_000));
    audioStore.receive(slot, recording);
  };
  const kept = async (audio: SlotAudio) => {
    await uploaded(audio);
    const upload = await audioStore.inspect(audio);
    if (upload) await audioStore.keep(audio, upload.version);
  };
  return { clock, audioStore, households, sweep, uploaded, kept };
};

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
