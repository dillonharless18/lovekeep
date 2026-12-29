import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeFakeHouseholdInvitesRepository } from "./fake-household-invites-repository";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { describeHouseholdInvitesRepository } from "./household-invites-repository.shared-suite";

describeHouseholdInvitesRepository("in-memory fake", async (households) => {
  const householdsRepository = makeFakeHouseholdsRepository(households);
  const sessionsRepository = makeFakeSessionsRepository();
  return {
    householdsRepository,
    householdInvitesRepository: makeFakeHouseholdInvitesRepository({ householdsRepository, sessionsRepository }),
    sessionsRepository,
    linkMember: async (householdId, memberId, identity) => {
      householdsRepository.linkIdentity(householdId, memberId, identity);
    },
  };
});
