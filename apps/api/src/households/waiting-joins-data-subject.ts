import { makeFakeClock } from "../clock/fake-clock";
import { makeCryptoIdGenerator } from "../ids/crypto-id-generator";
import type { Identity } from "../sessions/core";
import type { SessionsRepository } from "../sessions/ports";
import { keepSignedIn } from "../testing/redeeming";
import { linkedIdentities } from "./core";
import { makeCryptoJoinCodeGenerator } from "./crypto-join-code-generator";
import type { ExportSectionContract, HouseholdDataOwnerSubject } from "./household-data-owner.shared-suite";
import { makeHouseholdInvites } from "./household-invites-shell";
import type { HouseholdInvitesRepository, HouseholdsRepository } from "./ports";

export const waitingJoinsExportSection: ExportSectionContract = "none";

export const waitingJoinsOwnerSubject = (repositories: {
  readonly householdsRepository: HouseholdsRepository;
  readonly householdInvitesRepository: HouseholdInvitesRepository;
  readonly sessionsRepository: SessionsRepository;
}): HouseholdDataOwnerSubject => {
  const { householdsRepository, householdInvitesRepository } = repositories;
  const signedIn = keepSignedIn(repositories.sessionsRepository);
  const idGenerator = makeCryptoIdGenerator();
  const invites = makeHouseholdInvites({
    householdsRepository,
    householdInvitesRepository,
    joinCodeGenerator: makeCryptoJoinCodeGenerator(),
    idGenerator,
    clock: makeFakeClock(new Date("2026-12-24T18:00:00.000Z")),
  });

  const waitToJoinAnotherHousehold = async (joiner: Identity) => {
    const inviter: Identity = { provider: "apple", subject: `inviter-of-${joiner.subject}` };
    await householdsRepository.create({
      id: idGenerator.newHouseholdId(),
      language: "en",
      timeZone: "America/New_York",
      members: [
        { id: idGenerator.newMemberId(), name: "Robin", identity: inviter },
        { id: idGenerator.newMemberId(), name: "Casey" },
      ],
    });
    const invite = await invites.createHouseholdInviteFor(inviter);
    if (!invite.ok) throw new Error(invite.error);
    const redeemed = await invites.redeemJoinCodeFor(joiner, invite.value.joinCode, await signedIn(joiner));
    if (!redeemed.ok) throw new Error(redeemed.error);
  };

  return {
    owner: invites.householdData,
    privateEntries: "none",
    keepDataFor: async (household) => {
      for (const identity of linkedIdentities(household)) await waitToJoinAnotherHousehold(identity);
    },
    holdsDataFor: async (household) => {
      const waits = await Promise.all(linkedIdentities(household).map(householdInvitesRepository.findByJoiner));
      return waits.some((wait) => wait !== undefined);
    },
  };
};
