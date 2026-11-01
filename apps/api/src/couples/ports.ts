import type { Result } from "@kin/shared";
import type { ExternalIdentity } from "../sessions/core";
import type { Couple } from "./core";

export type CouplesRepository = {
  // The Couple that has a Member linked to this identity, if any.
  readonly findByIdentity: (identity: ExternalIdentity) => Promise<Couple | undefined>;
  // Stores a new Couple, unless one of its identities already belongs to a
  // Member, which can happen when two setups race.
  readonly create: (couple: Couple) => Promise<Result<void, "identity-already-linked">>;
  // Stores changes to an existing Couple.
  readonly save: (couple: Couple) => Promise<void>;
};
