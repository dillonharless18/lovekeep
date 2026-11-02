import type { HouseholdId, MemberChanges, Result } from "@kin/shared";
import type { Identity } from "../sessions/core";
import type { Household } from "./core";

export type HouseholdsRepository = {
  // The Household that has a Member linked to this identity, if any.
  readonly findByIdentity: (identity: Identity) => Promise<Household | undefined>;
  // Stores a new Household, unless one of its identities already belongs to a
  // Member, which can happen when two setups race.
  readonly create: (household: Household) => Promise<Result<void, "identity-already-linked">>;
  // Writes only the values named, of only the Members named, and only where
  // they belong to this Household. Nothing else about any Member changes: no
  // Member is added, removed, moved, reordered, linked or unlinked.
  readonly updateMembers: (
    householdId: HouseholdId,
    writes: readonly MemberChanges[],
  ) => Promise<void>;
};
