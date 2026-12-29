import { err, ok, type HouseholdId, type JoinCode, type Result } from "@lovekeep/shared";
import { sameIdentity, type Identity } from "../sessions/core";
import type { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import type { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { isLinkedToAnotherThan } from "./core";
import { isClosedToJoiners, isLive, type HouseholdInvite, type ReplaceConflict, type StoredHouseholdInvite } from "./household-invites-core";
import type { HouseholdInvitesRepository } from "./ports";

type HeldInvite = { readonly joinCode: JoinCode; readonly invite: StoredHouseholdInvite };

const withoutWaitingJoin = ({ householdId, memberId, expiresAt }: HouseholdInvite): HouseholdInvite => ({
  householdId,
  memberId,
  expiresAt,
});

export const makeFakeHouseholdInvitesRepository = (deps: {
  readonly householdsRepository: Pick<
    ReturnType<typeof makeFakeHouseholdsRepository>,
    "storedHousehold" | "linkIdentity"
  >;
  readonly sessionsRepository: Pick<ReturnType<typeof makeFakeSessionsRepository>, "isHeldBy">;
}): HouseholdInvitesRepository => {
  const { householdsRepository, sessionsRepository } = deps;
  const held = new Map<HouseholdId, HeldInvite>();
  const closedUntil = new Map<HouseholdId, Date>();

  const heldInvites = () =>
    [...held.values()].filter(({ invite }) => householdsRepository.storedHousehold(invite.householdId));
  const heldFor = (householdId: HouseholdId) =>
    heldInvites().find(({ invite }) => invite.householdId === householdId);
  const heldWith = (joinCode: JoinCode) => heldInvites().find((candidate) => candidate.joinCode === joinCode);
  const heldBy = (joiner: Identity) =>
    heldInvites().find(({ invite }) => invite.waitingJoin && sameIdentity(invite.waitingJoin.joiner, joiner));

  const hold = (joinCode: JoinCode, invite: StoredHouseholdInvite) =>
    held.set(invite.householdId, { joinCode, invite });

  const checkInvitedMemberUnlinked = ({ householdId, memberId }: HouseholdInvite): Result<void, ReplaceConflict> => {
    const stored = householdsRepository.storedHousehold(householdId);
    if (!stored) return err("household-gone");
    const unlinked = stored.members.some(({ id, identity }) => id === memberId && !identity);
    return unlinked ? ok(undefined) : err("member-already-linked");
  };

  const isJoinable = (invite: HouseholdInvite, now: Date) =>
    isLive(invite, now) && checkInvitedMemberUnlinked(invite).ok;

  const releaseWaitingJoin = ({ joinCode, invite }: HeldInvite) => hold(joinCode, withoutWaitingJoin(invite));

  return {
    replace: async (invite, joinCode, madeAt) => {
      const { householdId } = invite;
      const isClosed = isClosedToJoiners(closedUntil.get(householdId), madeAt);
      if (isClosed && householdsRepository.storedHousehold(householdId)) return err("household-being-deleted");
      const unlinked = checkInvitedMemberUnlinked(invite);
      if (!unlinked.ok) return unlinked;
      const holder = heldWith(joinCode);
      if (holder && holder.invite.householdId !== householdId) {
        throw new Error("another Household's invite has this join code");
      }
      hold(joinCode, invite);
      return ok(undefined);
    },
    closeToJoiners: async (householdId, staying, until) => {
      held.delete(householdId);
      const members = householdsRepository.storedHousehold(householdId)?.members ?? [];
      if (isLinkedToAnotherThan(members, staying)) return err("other-member-linked");
      closedUntil.set(householdId, until);
      return ok(undefined);
    },
    findByJoinCode: async (joinCode) => heldWith(joinCode)?.invite,
    findByHousehold: async (householdId) => heldFor(householdId)?.invite,
    findByJoiner: async (joiner) => heldBy(joiner)?.invite,
    cancel: async (householdId) => {
      if (!heldFor(householdId)) return err("no-household-invite");
      held.delete(householdId);
      return ok(undefined);
    },
    redeem: async (joinCode, waitingJoin, sessionToken) => {
      if (!sessionsRepository.isHeldBy(sessionToken, waitingJoin.joiner)) return err("not-signed-in");
      const redeemed = heldWith(joinCode);
      if (!redeemed || !isJoinable(redeemed.invite, waitingJoin.redeemedAt)) return err("join-code-not-valid");
      const alreadyWaiting = redeemed.invite.waitingJoin;
      if (alreadyWaiting) {
        return sameIdentity(alreadyWaiting.joiner, waitingJoin.joiner) ? ok(undefined) : err("join-code-not-valid");
      }

      const elsewhere = heldBy(waitingJoin.joiner);
      if (elsewhere && isLive(elsewhere.invite, waitingJoin.redeemedAt)) return err("already-waiting-to-join");
      if (elsewhere) releaseWaitingJoin(elsewhere);
      hold(joinCode, { ...redeemed.invite, waitingJoin });
      return ok(undefined);
    },
    confirm: async (householdId, waitingJoinId, confirmedAt) => {
      const confirmed = heldFor(householdId);
      const waitingJoin = confirmed?.invite.waitingJoin;
      if (!confirmed || waitingJoin?.id !== waitingJoinId) return err("no-waiting-join");
      if (!isJoinable(confirmed.invite, confirmedAt)) return err("no-waiting-join");

      const linked = householdsRepository.linkIdentity(householdId, confirmed.invite.memberId, waitingJoin.joiner);
      if (linked.ok) held.delete(householdId);
      else releaseWaitingJoin(confirmed);
      return linked;
    },
    decline: async (householdId, waitingJoinId) => {
      if (heldFor(householdId)?.invite.waitingJoin?.id !== waitingJoinId) return err("no-waiting-join");
      held.delete(householdId);
      return ok(undefined);
    },
    withdraw: async (joiner) => {
      const withdrawn = heldBy(joiner);
      if (!withdrawn) return err("no-waiting-join");
      releaseWaitingJoin(withdrawn);
      return ok(undefined);
    },
  };
};
