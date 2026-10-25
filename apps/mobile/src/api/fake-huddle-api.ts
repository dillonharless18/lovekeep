import { err, ok, type CoupleView } from "@huddle/shared";
import type { HuddleApi } from "./ports";

export const makeFakeHuddleApi = (state: {
  readonly couples: readonly CoupleView[];
  readonly unreachable?: boolean;
}): HuddleApi => ({
  getCouple: async (coupleId) => {
    if (state.unreachable) return err("unreachable");
    const couple = state.couples.find(({ id }) => id === coupleId);
    return couple ? ok(couple) : err("couple-not-found");
  },
});
