import { makeFakeHouseholdInvitesRepository } from "./fake-household-invites-repository";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { describeHouseholdInvitesRepository } from "./household-invites-repository.shared-suite";

describeHouseholdInvitesRepository("in-memory fake", async (households) => {
  const householdsRepository = makeFakeHouseholdsRepository(households);
  return {
    householdsRepository,
    householdInvitesRepository: makeFakeHouseholdInvitesRepository({ householdsRepository }),
    linkMember: async (householdId, memberId, identity) => {
      householdsRepository.linkIdentity(householdId, memberId, identity);
    },
  };
});
