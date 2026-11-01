import {
  err,
  ok,
  type CoupleChanges,
  type CoupleSetup,
  type CoupleView,
  type Result,
} from "@kin/shared";
import type { IdGenerator } from "../ids/ports";
import type { ExternalIdentity } from "../sessions/core";
import { setUpCouple, toCoupleView, updateCouple } from "./core";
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
    identity: ExternalIdentity,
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

    // A setup racing this one may have linked the identity since it was
    // loaded; the repository has the final say.
    const stored = await deps.couplesRepository.create(created.value);
    if (!stored.ok) return err("couple-already-set-up");
    return ok(toCoupleView(created.value, identity));
  },

  getCoupleFor: async (
    identity: ExternalIdentity,
  ): Promise<Result<CoupleView, "couple-not-set-up">> => {
    const couple = await deps.couplesRepository.findByIdentity(identity);
    return couple ? ok(toCoupleView(couple, identity)) : err("couple-not-set-up");
  },

  updateCoupleFor: async (
    identity: ExternalIdentity,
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
