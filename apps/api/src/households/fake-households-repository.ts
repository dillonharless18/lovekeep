import { err, ok, type HouseholdId } from "@kin/shared";
import type { Identity } from "../sessions/core";
import { asMembers, isLinkedTo, type Household, type Member } from "./core";
import type { HouseholdsRepository } from "./ports";

// A stored Member keeps the identity it was stored with.
const withIdentityOf = (stored: Member, member: Member): Member => {
  const { identity: _ignored, ...rest } = member;
  return stored.identity ? { ...rest, identity: stored.identity } : rest;
};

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

  const belongsToAnother = (member: Member, household: Household) =>
    [...households.values()].some(
      (other) => other.id !== household.id && other.members.some(({ id }) => id === member.id),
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
    // Like Postgres: a Member of another Household is left alone, and a stored
    // Member's identity never changes.
    save: async (household) => {
      const stored = households.get(household.id);
      const members = asMembers(
        household.members
          .filter((member) => !belongsToAnother(member, household))
          .map((member) => {
            const before = stored?.members.find(({ id }) => id === member.id);
            return before ? withIdentityOf(before, member) : member;
          }),
      );
      if (!members) throw new Error("A saved Household needs two Members of its own");
      households.set(household.id, { ...household, members });
    },
  };
};
