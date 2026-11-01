import { err, ok, type CoupleId } from "@kin/shared";
import type { ExternalIdentity } from "../sessions/core";
import { isLinkedTo, type Couple } from "./core";
import type { CouplesRepository } from "./ports";

export const makeFakeCouplesRepository = (
  seed: readonly Couple[] = [],
): CouplesRepository => {
  const couples = new Map<CoupleId, Couple>(
    seed.map((couple) => [couple.id, couple]),
  );

  const findByIdentity = async (identity: ExternalIdentity) =>
    [...couples.values()].find((couple) =>
      couple.members.some((member) => isLinkedTo(member, identity)),
    );

  return {
    findByIdentity,
    create: async (couple) => {
      for (const { identity } of couple.members) {
        if (identity && (await findByIdentity(identity))) return err("identity-already-linked");
      }
      couples.set(couple.id, couple);
      return ok(undefined);
    },
    save: async (couple) => {
      couples.set(couple.id, couple);
    },
  };
};
