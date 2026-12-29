import { HouseholdId, MeetingId } from "@lovekeep/shared";
import { makeFakeAudioStore } from "../audio/fake-audio-store";
import type { AudioStore, SlotAudio } from "../audio/ports";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { alexAndSam, jordanAndRiley } from "../testing/households";
import { firstMeetingId } from "../testing/meetings";
import { recording } from "../testing/recording";
import { makeAudioSweep } from "./audio-sweep";
import { makeFakeMeetingsRepository } from "./fake-meetings-repository";
import type { MeetingsRepository } from "./ports";

const writtenAt = new Date("2026-11-20T17:00:00Z");
export const aDayAndAMinuteLater = new Date(writtenAt.getTime() + 24 * 60 * 60_000 + 60_000);
export const alexAndSamsMeeting: SlotAudio = { householdId: alexAndSam.id, meetingId: firstMeetingId, slotNumber: 1 };
export const jordanAndRileysMeeting: SlotAudio = {
  householdId: jordanAndRiley.id,
  meetingId: MeetingId.parse("7b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
  slotNumber: 1,
};
const taylorAndMorgan: Household = { ...jordanAndRiley, id: HouseholdId.parse("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d") };
export const taylorAndMorgansMeeting: SlotAudio = {
  householdId: taylorAndMorgan.id,
  meetingId: MeetingId.parse("7c3d4e5f-6a7b-4c8d-8e9f-1a2b3c4d5e6f"),
  slotNumber: 1,
};

export const setUpAudioSweep = (
  breakStore: (store: AudioStore) => Partial<AudioStore> = () => ({}),
  breakMeetings: (repository: MeetingsRepository) => Partial<MeetingsRepository> = () => ({}),
) => {
  const clock = makeFakeClock(writtenAt);
  const audioStore = makeFakeAudioStore(clock);
  const households = makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley, taylorAndMorgan]);
  const meetings = makeFakeMeetingsRepository();
  const sweep = makeAudioSweep({
    meetingsRepository: { ...meetings, ...breakMeetings(meetings) },
    audioStore: { ...audioStore, ...breakStore(audioStore) },
    householdsRepository: households,
    clock,
  });
  const uploaded = async (audio: SlotAudio) => {
    const { householdId, meetingId } = audio;
    const until = new Date(clock.now().getTime() + 15 * 60_000);
    await meetings.add({ id: meetingId, householdId, status: "in-progress", startedAt: clock.now() });
    await meetings.changeUploadSlot(householdId, meetingId, { heldNumber: 0, until, recordingNumber: 1 });
    const slot = await audioStore.uploadSlotFor(audio, until);
    audioStore.receive(slot, recording);
  };
  const kept = async (audio: SlotAudio) => {
    await uploaded(audio);
    await audioStore.keep(audio);
  };
  return { clock, audioStore, households, meetings, sweep, uploaded, kept };
};
