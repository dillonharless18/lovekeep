import { err, ok, type HouseholdId, type MemberChanges, type Result } from "@kin/shared";
import { sameIdentity, type Identity } from "../sessions/core";
import { isLinkedTo, membersOrThrow, type Household, type Member } from "./core";
import type { HouseholdInvite, ReplaceConflict } from "./household-invites-core";
import type { HouseholdsRepository } from "./ports";

type InvitedMember = Pick<HouseholdInvite, "householdId" | "memberId">;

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

  const householdToJoin = ({ householdId, memberId }: InvitedMember): Result<Household, ReplaceConflict> => {
    const stored = households.get(householdId);
    if (!stored) return err("household-gone");
    const unlinked = stored.members.some(({ id, identity }) => id === memberId && !identity);
    return unlinked ? ok(stored) : err("member-already-linked");
  };

  const linkMember = (
    invited: InvitedMember,
    identity: Identity,
  ): Result<void, ReplaceConflict | "identity-already-linked"> => {
    const joined = householdToJoin(invited);
    if (!joined.ok) return joined;
    if (householdOf(identity)) return err("identity-already-linked");
    const link = (member: Member) => (member.id === invited.memberId ? { ...member, identity } : member);
    const members = membersOrThrow(joined.value.members.map(link));
    households.set(invited.householdId, { ...joined.value, members });
    return ok(undefined);
  };

  return {
    ...repository,
    householdToJoin,
    linkMember,
    simulateDeleteOutage: (error: Error | undefined) => {
      deleteOutage = error;
    },
  };
};
