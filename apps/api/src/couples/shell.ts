import {
  err,
  ok,
  type CoupleChanges,
  type CoupleSetup,
  type CoupleView,
  type Result,
} from "@kin/shared";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import { afterCoupleCreated, setUpCouple, toCoupleView, updateCouple } from "./core";
import type { CouplesRepository } from "./ports";

export type CouplesDeps = {
  readonly couplesRepository: CouplesRepository;
  readonly idGenerator: IdGenerator;
};

// Every operation works on the signed-in user's own Couple, found through
// their identity. No operation takes a Couple id, so none can reach another
// Couple's data.
export const makeCouples = (deps: CouplesDeps) => ({
  setUpCouple: async (
    identity: Identity,
    setup: CoupleSetup,
  ): Promise<Result<CoupleView, "couple-already-set-up">> => {
    const created = setUpCouple({
      existing: await deps.couplesRepository.findByIdentity(identity),
      ids: {
        coupleId: deps.idGenerator.newCoupleId(),
        yourMemberId: deps.idGenerator.newMemberId(),
        partnerMemberId: deps.idGenerator.newMemberId(),
      },
      identity,
      setup,
    });
    if (!created.ok) return created;

    const stored = await deps.couplesRepository.create(created.value);
    return afterCoupleCreated(stored, created.value, identity);
  },

  getCoupleFor: async (
    identity: Identity,
  ): Promise<Result<CoupleView, "couple-not-set-up">> => {
    const couple = await deps.couplesRepository.findByIdentity(identity);
    return couple ? ok(toCoupleView(couple, identity)) : err("couple-not-set-up");
  },

  updateCoupleFor: async (
    identity: Identity,
    changes: CoupleChanges,
  ): Promise<Result<CoupleView, "couple-not-set-up">> => {
    const couple = await deps.couplesRepository.findByIdentity(identity);
    if (!couple) return err("couple-not-set-up");

    const updated = updateCouple(couple, identity, changes);
    await deps.couplesRepository.save(updated);
    return ok(toCoupleView(updated, identity));
  },
});

export type Couples = ReturnType<typeof makeCouples>;
