import type { OfflineHousehold } from "./core";
import type { OfflineStore } from "./ports";

export const makeFakeOfflineStore = (): OfflineStore => {
  let saved: { token: string; household: OfflineHousehold } | undefined;
  return {
    load: async (token) => saved?.token === token ? saved.household : undefined,
    save: async (token, household) => { saved = { token, household }; },
    clear: async () => { saved = undefined; },
  };
};
