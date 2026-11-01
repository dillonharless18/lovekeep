import { CoupleView, err, ok } from "@kin/shared";
import type { KinApi } from "./ports";

export const makeHttpKinApi = (baseUrl: string): KinApi => ({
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
