import { err, ok, type HouseholdId, type MemberChanges, type MemberId, type Result } from "@kin/shared";
import { sameIdentity, type Identity } from "../sessions/core";
import { isLinkedTo, membersOrThrow, type Household, type Member } from "./core";
import type { HouseholdsRepository } from "./ports";

const withWrite = (member: Member, write: MemberChanges | undefined): Member => {
  if (!write) return member;
  const { email: before, ...rest } = member;
  const email = write.email === undefined ? before : (write.email ?? undefined);
  return { ...rest, name: write.name ?? member.name, ...(email === undefined ? {} : { email }) };
};

export const makeFakeHouseholdsRepository = (seed: readonly Household[] = []) => {
  const households = new Map<HouseholdId, Household>(
    seed.map((household) => [household.id, household]),
  );
  let deleteOutage: Error | undefined;

  const householdOf = (identity: Identity) =>
    [...households.values()].find((household) =>
      household.members.some((member) => isLinkedTo(member, identity)),
    );

  const identities = (household: Household) =>
    household.members.flatMap(({ identity }) => (identity ? [identity] : []));

  const repository: HouseholdsRepository = {
    findByIdentity: async (identity) => householdOf(identity),
    findById: async (householdId) => households.get(householdId),
    existingHouseholdIds: async (householdIds) => householdIds.filter((householdId) => households.has(householdId)),
    create: async (household) => {
      const created = identities(household);
      const sharedWithin = created.some((identity, index) =>
        created.slice(index + 1).some((other) => sameIdentity(identity, other)),
      );
      if (sharedWithin) return err("identity-already-linked");
      for (const identity of created) {
        if (householdOf(identity)) return err("identity-already-linked");
      }
      households.set(household.id, household);
      return ok(undefined);
    },
    updateMembers: async (householdId, writes) => {
      const stored = households.get(householdId);
      if (!stored) return;
      const write = (member: Member) => withWrite(member, writes.find(({ id }) => id === member.id));
      households.set(householdId, { ...stored, members: membersOrThrow(stored.members.map(write)) });
    },
    setTimeZone: async (householdId, timeZone) => {
      const stored = households.get(householdId);
      if (stored) households.set(householdId, { ...stored, timeZone });
    },
    deleteHousehold: async (householdId) => {
      if (deleteOutage) throw deleteOutage;
      households.delete(householdId);
    },
  };

  const linkMember = (
    { householdId, memberId }: { readonly householdId: HouseholdId; readonly memberId: MemberId },
    identity: Identity,
  ): Result<void, "member-already-linked" | "identity-already-linked"> => {
    const stored = households.get(householdId);
    const unlinked = stored?.members.some(({ id, identity: linked }) => id === memberId && !linked);
    if (!stored || !unlinked) return err("member-already-linked");
    if (householdOf(identity)) return err("identity-already-linked");
    const link = (member: Member) => (member.id === memberId ? { ...member, identity } : member);
    households.set(householdId, { ...stored, members: membersOrThrow(stored.members.map(link)) });
    return ok(undefined);
  };

  return {
    ...repository,
    linkMember,
    simulateDeleteOutage: (error: Error | undefined) => {
      deleteOutage = error;
    },
  };
};
