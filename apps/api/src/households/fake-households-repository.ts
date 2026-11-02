import { err, ok, type HouseholdId } from "@kin/shared";
import type { Identity } from "../sessions/core";
import { isLinkedTo, type Household } from "./core";
import type { HouseholdsRepository } from "./ports";

export const makeFakeHouseholdsRepository = (
  seed: readonly Household[] = [],
): HouseholdsRepository => {
  const households = new Map<HouseholdId, Household>(
    seed.map((household) => [household.id, household]),
  );

  const findByIdentity = async (identity: Identity) =>
    [...households.values()].find((household) =>
      household.members.some((member) => isLinkedTo(member, identity)),
    );

  return {
    findByIdentity,
    create: async (household) => {
      for (const { identity } of household.members) {
        if (identity && (await findByIdentity(identity))) return err("identity-already-linked");
      }
      households.set(household.id, household);
      return ok(undefined);
    },
    save: async (household) => {
      households.set(household.id, household);
    },
  };
};
