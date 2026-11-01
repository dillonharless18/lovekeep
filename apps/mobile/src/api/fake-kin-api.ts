import { err, ok, type CoupleView } from "@kin/shared";
import type { KinApi } from "./ports";

export const makeFakeKinApi = (state: {
  readonly couples: readonly CoupleView[];
  readonly unreachable?: boolean;
}): KinApi => ({
  getCouple: async (coupleId) => {
    if (state.unreachable) return err("unreachable");
    const couple = state.couples.find(({ id }) => id === coupleId);
    return couple ? ok(couple) : err("couple-not-found");
  },
});
