import { err, ok, type JoinCode } from "@kin/shared";
import type { makeFakeHouseholdsRepository } from "./fake-households-repository";
import type { HouseholdInvite } from "./household-invites-core";
import type { HouseholdInvitesRepository } from "./ports";

export const makeFakeHouseholdInvitesRepository = (deps: {
  readonly householdsRepository: Pick<
    ReturnType<typeof makeFakeHouseholdsRepository>,
    "findById" | "householdToJoin" | "linkMember"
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

  return {
    replace: async (invite, joinCode) => {
      const household = householdsRepository.householdToJoin(invite);
      if (!household.ok) return household;
      removeInvitesOf(invite.householdId);
      invites.set(joinCode, invite);
      return ok(undefined);
    },
    findByJoinCode,
    cancel: async (householdId) =>
      removeInvitesOf(householdId) > 0 ? ok(undefined) : err("no-household-invite"),
    redeem: async (joinCode, joiner) => {
      const invite = await findByJoinCode(joinCode);
      if (!invite || !invites.has(joinCode)) return err("join-code-not-valid");
      const linked = householdsRepository.linkMember(invite, joiner);
      if (!linked.ok) return err(linked.error === "identity-already-linked" ? linked.error : "join-code-not-valid");
      invites.delete(joinCode);
      return linked;
    },
  };
};
