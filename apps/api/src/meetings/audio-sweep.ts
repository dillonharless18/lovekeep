import type { AudioStore } from "../audio/ports";
import type { Clock } from "../clock/ports";
import type { HouseholdsRepository } from "../households/ports";
import { decideAudioSweep, type AudioSweep } from "./core";

export type AudioSweepDeps = {
  readonly audioStore: Pick<AudioStore, "householdsHoldingAudio" | "deleteFor">;
  readonly householdsRepository: Pick<HouseholdsRepository, "existingHouseholdIds">;
  readonly clock: Clock;
};

export type AudioSweepReport =
  | Extract<AudioSweep, { kind: "refused" }>
  | { readonly kind: "swept"; readonly swept: number; readonly goneWithKeptAudio: number };

export const makeAudioSweep = ({ audioStore, householdsRepository, clock }: AudioSweepDeps) => ({
  sweepAudioWithoutHousehold: async (): Promise<AudioSweepReport> => {
    const holdingAudio = await audioStore.householdsHoldingAudio();
    const existing = await householdsRepository.existingHouseholdIds(holdingAudio.map(({ householdId }) => householdId));
    const sweep = decideAudioSweep(holdingAudio, existing, clock.now());
    if (sweep.kind === "refused") return sweep;
    for (const householdId of sweep.delete) await audioStore.deleteFor(householdId);
    return { kind: "swept", swept: sweep.delete.length, goneWithKeptAudio: sweep.goneWithKeptAudio };
  },
});

export type AudioSweepOperations = ReturnType<typeof makeAudioSweep>;
