import { CoupleView, err, ok } from "@huddle/shared";
import type { HuddleApi } from "./ports";

export const makeHttpHuddleApi = (baseUrl: string): HuddleApi => ({
  getCouple: async (coupleId) => {
    try {
      const response = await fetch(`${baseUrl}/couples/${coupleId}`);
      if (response.status === 404) return err("couple-not-found");
      if (!response.ok) return err("unreachable");

      const couple = CoupleView.safeParse(await response.json());
      return couple.success ? ok(couple.data) : err("unreachable");
    } catch {
      // Network failure or a body that isn't JSON.
      return err("unreachable");
    }
  },
});
