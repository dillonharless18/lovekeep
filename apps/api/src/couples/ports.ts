import type { CoupleId } from "@huddle/shared";
import type { Couple } from "./core";

export type CouplesRepository = {
  readonly findById: (id: CoupleId) => Promise<Couple | undefined>;
  readonly save: (couple: Couple) => Promise<void>;
};
