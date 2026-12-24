import { err, ok, type JoinCode, type Result } from "@kin/shared";
import type { makeFakeHouseholdsRepository } from "./fake-households-repository";
import type { HouseholdInvite, ReplaceConflict } from "./household-invites-core";
import type { HouseholdInvitesRepository } from "./ports";

export const makeFakeHouseholdInvitesRepository = (deps: {
  readonly householdsRepository: Pick<
    ReturnType<typeof makeFakeHouseholdsRepository>,
    "findById" | "storedHousehold" | "linkIdentity"
  >;
}): HouseholdInvitesRepository => {
  const { householdsRepository } = deps;
  const invites = new Map<JoinCode, HouseholdInvite>();

  const findByJoinCode = async (joinCode: JoinCode) => {
    const invite = invites.get(joinCode);
    return invite && (await householdsRepository.findById(invite.householdId)) ? invite : undefined;
  };

  const removeInvitesOf = (householdId: HouseholdInvite["householdId"]) => {
    const held = [...invites].filter(([, invite]) => invite.householdId === householdId);
    for (const [joinCode] of held) invites.delete(joinCode);
    return held.length;
  };

  const checkInvitedMemberUnlinked = ({ householdId, memberId }: HouseholdInvite): Result<void, ReplaceConflict> => {
    const stored = householdsRepository.storedHousehold(householdId);
    if (!stored) return err("household-gone");
    const unlinked = stored.members.some(({ id, identity }) => id === memberId && !identity);
    return unlinked ? ok(undefined) : err("member-already-linked");
  };

  return {
    replace: async (invite, joinCode) => {
      const joinable = checkInvitedMemberUnlinked(invite);
      if (!joinable.ok) return joinable;
      removeInvitesOf(invite.householdId);
      invites.set(joinCode, invite);
      return ok(undefined);
    },
    findByJoinCode,
    cancel: async (householdId) =>
      removeInvitesOf(householdId) > 0 ? ok(undefined) : err("no-household-invite"),
    redeem: async (joinCode, joiner) => {
      const invite = await findByJoinCode(joinCode);
      if (!invite || !invites.has(joinCode) || !checkInvitedMemberUnlinked(invite).ok) return err("join-code-not-valid");
      const linked = householdsRepository.linkIdentity(invite.householdId, invite.memberId, joiner);
      if (!linked.ok) return linked;
      invites.delete(joinCode);
      return ok(undefined);
    },
  };
};
