import { err, ok, type HouseholdId, type MemberChanges, type MemberId, type Result } from "@lovekeep/shared";
import { sameIdentity, type Identity } from "../sessions/core";
import { hasSameLink, isLinkedTo, linkedIdentities, memberIdOf, membersOrThrow, memberWithId, withLoveLanguages, type Household, type Member } from "./core";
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
  let afterNextLoad = () => {};

  const householdOf = (identity: Identity) =>
    [...households.values()].find((household) =>
      household.members.some((member) => isLinkedTo(member, identity)),
    );

  const repository: HouseholdsRepository = {
    findByIdentity: async (identity) => {
      const loaded = householdOf(identity);
      afterNextLoad();
      afterNextLoad = () => {};
      return loaded;
    },
    findById: async (householdId) => households.get(householdId),
    existingHouseholdIds: async (householdIds) => householdIds.filter((householdId) => households.has(householdId)),
    create: async (household) => {
      const created = linkedIdentities(household);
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
    updateMembers: async (loaded, writes) => {
      const stored = households.get(loaded.id);
      if (!stored) return;
      const write = (member: Member) => {
        const named = writes.find(({ id }) => id === member.id);
        const stillLinkedAsLoaded = hasSameLink(member, memberWithId(loaded, member.id)?.identity);
        return withWrite(member, named && !stillLinkedAsLoaded ? { ...named, email: undefined } : named);
      };
      households.set(loaded.id, { ...stored, members: membersOrThrow(stored.members.map(write)) });
    },
    setLoveLanguages: async (loaded, caller, memberId, loveLanguages) => {
      const stored = households.get(loaded.id);
      const target = stored && memberWithId(stored, memberId);
      const stillLinkedAsLoaded = target && hasSameLink(target, memberWithId(loaded, memberId)?.identity);
      if (!stillLinkedAsLoaded || !memberIdOf(stored, caller)) return err("household-changed");
      const choose = (member: Member) => (member === target ? withLoveLanguages(member, loveLanguages) : member);
      households.set(loaded.id, { ...stored, members: membersOrThrow(stored.members.map(choose)) });
      return ok(undefined);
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

  const linkIdentity = (
    householdId: HouseholdId,
    memberId: MemberId,
    identity: Identity,
  ): Result<void, "identity-already-linked"> => {
    if (householdOf(identity)) return err("identity-already-linked");
    const stored = households.get(householdId);
    if (!stored) return ok(undefined);
    const link = (member: Member) => (member.id === memberId && !member.identity ? { ...member, identity } : member);
    households.set(householdId, { ...stored, members: membersOrThrow(stored.members.map(link)) });
    return ok(undefined);
  };

  const unlinkKeepingOnlyName = (householdId: HouseholdId, memberId: MemberId) => {
    const stored = households.get(householdId);
    if (!stored) return;
    const unlink = (member: Member): Member => (member.id === memberId ? { id: member.id, name: member.name } : member);
    households.set(householdId, { ...stored, members: membersOrThrow(stored.members.map(unlink)) });
  };

  return {
    ...repository,
    storedHousehold: (householdId: HouseholdId) => households.get(householdId),
    isLinkedAnywhere: (identity: Identity) => householdOf(identity) !== undefined,
    linkIdentity,
    unlinkKeepingOnlyName,
    simulateChangeAfterNextLoad: (change: () => void) => {
      afterNextLoad = change;
    },
    simulateDeleteOutage: (error: Error | undefined) => {
      deleteOutage = error;
    },
  };
};
