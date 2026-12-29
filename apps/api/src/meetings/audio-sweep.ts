import type { HouseholdId } from "@lovekeep/shared";
import type { AudioStore } from "../audio/ports";
import type { Clock } from "../clock/ports";
import type { HouseholdsRepository } from "../households/ports";
import { decideAudioSweep, decideGoneHouseholdsAudio, type AudioSweep } from "./core";

export type AudioSweepDeps = {
  readonly audioStore: Pick<AudioStore, "householdsHoldingAudio" | "audioHeldFor" | "deleteFor">;
  readonly householdsRepository: Pick<HouseholdsRepository, "existingHouseholdIds">;
  readonly clock: Clock;
};

export type AudioSweepReport =
  | Extract<AudioSweep, { kind: "refused" }>
  | { readonly kind: "swept"; readonly swept: number; readonly goneWithKeptAudio: number; readonly failed: number };

const unlessItFails = async <Outcome>(work: () => Promise<Outcome>): Promise<Outcome | "failed"> => {
  try {
    return await work();
  } catch {
    return "failed";
  }
};

const count = <Outcome>(outcomes: readonly Outcome[], counted: Outcome) => outcomes.filter((outcome) => outcome === counted).length;

export const makeAudioSweep = ({ audioStore, householdsRepository, clock }: AudioSweepDeps) => {
  const sweepGoneHousehold = async (householdId: HouseholdId) => {
    const held = await audioStore.audioHeldFor(householdId);
    if (!held) return "nothing-held";
    const decision = decideGoneHouseholdsAudio(held, clock.now());
    if (decision === "delete") await audioStore.deleteFor(householdId);
    return decision;
  };

  return {
    sweepUnusedAudio: async (): Promise<AudioSweepReport> => {
      const holdingAudio = await audioStore.householdsHoldingAudio();
      const sweep = decideAudioSweep(holdingAudio, await householdsRepository.existingHouseholdIds(holdingAudio));
      if (sweep.kind === "refused") return sweep;
      const outcomes: Awaited<ReturnType<typeof sweepGoneHousehold> | "failed">[] = [];
      for (const householdId of sweep.gone) outcomes.push(await unlessItFails(() => sweepGoneHousehold(householdId)));
      return {
        kind: "swept",
        swept: count(outcomes, "delete"),
        goneWithKeptAudio: count(outcomes, "leave-kept"),
        failed: count(outcomes, "failed"),
      };
    },
  };
};

export type AudioSweepOperations = ReturnType<typeof makeAudioSweep>;
