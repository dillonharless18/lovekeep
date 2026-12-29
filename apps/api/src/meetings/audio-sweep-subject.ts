import { MeetingId } from "@lovekeep/shared";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import type { AudioStore, SlotAudio } from "../audio/ports";
import { makeFakeClock } from "../clock/fake-clock";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { recording } from "../testing/recording";
import { makeAudioSweep } from "./audio-sweep";

const writtenAt = new Date("2026-11-20T17:00:00Z");
export const aDayAndAMinuteLater = new Date(writtenAt.getTime() + 24 * 60 * 60_000 + 60_000);
export const alexAndSamsMeeting: SlotAudio = { householdId: alexAndSam.id, meetingId: firstMeetingId, slotNumber: 1 };
export const jordanAndRileysMeeting: SlotAudio = {
  householdId: jordanAndRiley.id,
  meetingId: MeetingId.parse("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
  slotNumber: 1,
};

export const setUpAudioSweep = (breakStore: (store: AudioStore) => Partial<AudioStore> = () => ({})) => {
  const clock = makeFakeClock(writtenAt);
  const audioStore = makeFakeAudioStore(clock);
  const households = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]);
  const sweep = makeAudioSweep({
    audioStore: { ...audioStore, ...breakStore(audioStore) },
    householdsRepository: households,
    clock,
  });
  const uploaded = async (audio: SlotAudio) => {
    const slot = await audioStore.uploadSlotFor(audio, new Date(clock.now().getTime() + 15 * 60_000));
    audioStore.receive(slot, recording);
  };
  const kept = async (audio: SlotAudio) => {
    await uploaded(audio);
    await audioStore.keep(audio);
  };
  return { clock, audioStore, households, sweep, uploaded, kept };
};
