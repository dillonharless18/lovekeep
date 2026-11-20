import { err, ok, type HouseholdId, type MemberChanges } from "@kin/shared";
import { sameIdentity, type Identity } from "../sessions/core";
import { isLinkedTo, membersOf, type Household, type Member } from "./core";
import type { HouseholdsRepository } from "./ports";

const withWrite = (member: Member, write: MemberChanges | undefined): Member => {
  if (!write) return member;
  const { email: before, ...rest } = member;
  const email = write.email === undefined ? before : (write.email ?? undefined);
  return { ...rest, name: write.name ?? member.name, ...(email === undefined ? {} : { email }) };
};

// Follows the same rules as Postgres: an identity belongs to one Member at
// most, and an update writes only what it names within its own Household.
export const makeFakeHouseholdsRepository = (seed: readonly Household[] = []) => {
  const households = new Map<HouseholdId, Household>(
    seed.map((household) => [household.id, household]),
  );
  // Set by simulateDeleteOutage: deleting a Household then fails the way an
  // unreachable database would, while reads still work.
  let deleteOutage: Error | undefined;

  const findByIdentity = async (identity: Identity) =>
    [...households.values()].find((household) =>
      household.members.some((member) => isLinkedTo(member, identity)),
    );

  const identities = (household: Household) =>
    household.members.flatMap(({ identity }) => (identity ? [identity] : []));

  const repository: HouseholdsRepository = {
    findByIdentity,
    create: async (household) => {
      const created = identities(household);
      const sharedWithin = created.some((identity, index) =>
        created.slice(index + 1).some((other) => sameIdentity(identity, other)),
      );
      if (sharedWithin) return err("identity-already-linked");
      for (const identity of created) {
        if (await findByIdentity(identity)) return err("identity-already-linked");
      }
      households.set(household.id, household);
      return ok(undefined);
    },
    updateMembers: async (householdId, writes) => {
      const stored = households.get(householdId);
      if (!stored) return;
      const write = (member: Member) => withWrite(member, writes.find(({ id }) => id === member.id));
      households.set(householdId, { ...stored, members: membersOf(stored.members.map(write)) });
    },
    deleteHousehold: async (householdId) => {
      if (deleteOutage) throw deleteOutage;
      households.delete(householdId);
    },
  };

  return {
    ...repository,
    simulateDeleteOutage: (error: Error | undefined) => {
      deleteOutage = error;
    },
  };
};
