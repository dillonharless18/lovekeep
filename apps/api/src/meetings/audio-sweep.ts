import type { HouseholdId, MeetingId } from "@lovekeep/shared";
import type { HeldAudio } from "../audio/meeting-audio";
import type { AudioStore } from "../audio/ports";
import type { Clock } from "../clock/ports";
import type { HouseholdsRepository } from "../households/ports";
import { decideAudioSweep, decideGoneHouseholdsAudio, decideUnusedAudio, type AudioSweep } from "./core";
import { moveToNextUploadSlot } from "./next-upload-slot";
import type { MeetingsRepository } from "./ports";

export type AudioSweepDeps = {
  readonly audioStore: Pick<AudioStore, "householdsHoldingAudio" | "audioHeldFor" | "clearUploads" | "deleteEarlier" | "delete" | "deleteFor">;
  readonly meetingsRepository: Pick<MeetingsRepository, "find" | "changeUploadSlot">;
  readonly householdsRepository: Pick<HouseholdsRepository, "existingHouseholdIds">;
  readonly clock: Clock;
};

export type AudioSweepReport =
  | Extract<AudioSweep, { kind: "refused" }>
  | {
      readonly kind: "swept";
      readonly swept: number;
      readonly goneWithKeptAudio: number;
      readonly meetingsCleared: number;
      readonly unmatched: number;
      readonly failed: number;
    };

const unlessItFails = async <Outcome>(work: () => Promise<Outcome>): Promise<Outcome | "failed"> => {
  try {
    return await work();
  } catch {
    return "failed";
  }
};

const count = <Outcome>(outcomes: readonly Outcome[], counted: Outcome) => outcomes.filter((outcome) => outcome === counted).length;

export const makeAudioSweep = (deps: AudioSweepDeps) => {
  const { audioStore, householdsRepository, meetingsRepository, clock } = deps;

  const sweepGoneHousehold = async (householdId: HouseholdId) => {
    const held = await audioStore.audioHeldFor(householdId);
    if (!held) return "nothing-held";
    const decision = decideGoneHouseholdsAudio(held, clock.now());
    if (decision === "delete") await audioStore.deleteFor(householdId);
    return decision;
  };

  const sweepMeeting = async (householdId: HouseholdId, meetingId: MeetingId, held: readonly HeldAudio[]) => {
    const unused = decideUnusedAudio(await meetingsRepository.find(householdId, meetingId), held, clock.now());
    switch (unused.kind) {
      case "none":
        return "nothing-unused";
      case "meeting-not-stored":
        return "unmatched";
      case "close-slot": {
        const closed = await moveToNextUploadSlot(deps, unused.meeting, unused.nextSlot);
        return closed.ok ? "cleared" : "changed-meanwhile";
      }
      case "delete-earlier":
        await audioStore.deleteEarlier(unused.slot);
        return "cleared";
      case "delete-beside-accepted":
        await audioStore.clearUploads(householdId, [unused.slot]);
        await audioStore.deleteEarlier(unused.slot);
        return "cleared";
      case "delete-all":
        await audioStore.delete(unused.slot);
        return "cleared";
    }
  };

  const sweepExistingHousehold = async (householdId: HouseholdId) => {
    const { audio = [], unreadable = 0 } = (await audioStore.audioHeldFor(householdId)) ?? {};
    const outcomes: Awaited<ReturnType<typeof sweepMeeting> | "failed">[] = [];
    for (const meetingId of new Set(audio.map((held) => held.meetingId))) {
      const held = audio.filter((one) => one.meetingId === meetingId);
      outcomes.push(await unlessItFails(() => sweepMeeting(householdId, meetingId, held)));
    }
    return {
      meetingsCleared: count(outcomes, "cleared"),
      unmatched: count(outcomes, "unmatched") + unreadable,
      failed: count(outcomes, "failed"),
    };
  };

  return {
    sweepUnusedAudio: async (): Promise<AudioSweepReport> => {
      const holdingAudio = await audioStore.householdsHoldingAudio();
      const sweep = decideAudioSweep(holdingAudio, await householdsRepository.existingHouseholdIds(holdingAudio));
      if (sweep.kind === "refused") return sweep;
      const outcomes: Awaited<ReturnType<typeof sweepGoneHousehold> | "failed">[] = [];
      for (const householdId of sweep.gone) outcomes.push(await unlessItFails(() => sweepGoneHousehold(householdId)));
      const existing: Awaited<ReturnType<typeof sweepExistingHousehold>>[] = [];
      for (const householdId of sweep.existing) {
        const swept = await unlessItFails(() => sweepExistingHousehold(householdId));
        existing.push(swept === "failed" ? { meetingsCleared: 0, unmatched: 0, failed: 1 } : swept);
      }
      return {
        kind: "swept",
        swept: count(outcomes, "delete"),
        goneWithKeptAudio: count(outcomes, "leave-kept"),
        meetingsCleared: existing.reduce((total, { meetingsCleared }) => total + meetingsCleared, 0),
        unmatched: existing.reduce((total, { unmatched }) => total + unmatched, 0),
        failed: existing.reduce((total, { failed }) => total + failed, count(outcomes, "failed")),
      };
    },
  };
};

export type AudioSweepOperations = ReturnType<typeof makeAudioSweep>;
