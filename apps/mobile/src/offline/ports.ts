import type { OfflineHousehold } from "./core";

export type OfflineStore = {
  readonly load: (sessionToken: string) => Promise<OfflineHousehold | undefined>;
  readonly save: (sessionToken: string, household: OfflineHousehold) => Promise<void>;
  readonly clear: () => Promise<void>;
};
