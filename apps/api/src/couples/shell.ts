import {
  err,
  ok,
  type CoupleId,
  type CoupleView,
  type Result,
} from "@huddle/shared";
import { toCoupleView } from "./core";
import type { CouplesRepository } from "./ports";

export type CouplesDeps = {
  readonly couplesRepository: CouplesRepository;
};

export const makeCouples = (deps: CouplesDeps) => ({
  getCouple: async (
    id: CoupleId,
  ): Promise<Result<CoupleView, "couple-not-found">> => {
    const couple = await deps.couplesRepository.findById(id);
    return couple ? ok(toCoupleView(couple)) : err("couple-not-found");
  },
});

export type Couples = ReturnType<typeof makeCouples>;
