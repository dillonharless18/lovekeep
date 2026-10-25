import type { CoupleId } from "@huddle/shared";
import type { Couple } from "./core";
import type { CouplesRepository } from "./ports";

export const makeFakeCouplesRepository = (
  seed: readonly Couple[] = [],
): CouplesRepository => {
  const couples = new Map<CoupleId, Couple>(
    seed.map((couple) => [couple.id, couple]),
  );

  return {
    findById: async (id) => couples.get(id),
    save: async (couple) => {
      couples.set(couple.id, couple);
    },
  };
};
