import type { JoinCode } from "@lovekeep/shared";
import type { HouseholdInvite, WaitingJoin } from "../households/household-invites-core";
import type { HouseholdInvitesRepository } from "../households/ports";
import type { Identity } from "../sessions/core";
import type { SessionsRepository } from "../sessions/ports";

export const sessionTokenOf = ({ provider, subject }: Identity) => `session-of-${provider}-${subject}`;

export const keepSignedIn = (sessionsRepository: SessionsRepository) => {
  let turn = Promise.resolve();
  return async (identity: Identity) => {
    const token = sessionTokenOf(identity);
    turn = turn.then(async () => {
      if (!(await sessionsRepository.findIdentity(token))) await sessionsRepository.save(token, identity);
    });
    await turn;
    return token;
  };
};

const BEFORE_ANY_CLOSE_ENDS = new Date(0);

export const redeemingWhileSignedIn = (
  invites: HouseholdInvitesRepository,
  sessionsRepository: SessionsRepository,
) => {
  const signedIn = keepSignedIn(sessionsRepository);
  return {
    ...invites,
    replace: (invite: HouseholdInvite, joinCode: JoinCode, madeAt = BEFORE_ANY_CLOSE_ENDS) => invites.replace(invite, joinCode, madeAt),
    redeem: async (joinCode: JoinCode, waitingJoin: WaitingJoin) =>
      invites.redeem(joinCode, waitingJoin, await signedIn(waitingJoin.joiner)),
  };
};

export type InvitesWhileSignedIn = ReturnType<typeof redeemingWhileSignedIn>;
