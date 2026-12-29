import { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeFakeTopicsRepository } from "../topics/fake-topics-repository";
import { makeFakeHouseholdAccessRepository } from "./fake-household-access-repository";
import { makeFakeHouseholdInvitesRepository } from "./fake-household-invites-repository";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { describeHouseholdAccessRepository } from "./household-access-repository.shared-suite";

describeHouseholdAccessRepository("in-memory fake", async (households) => {
  const householdsRepository = makeFakeHouseholdsRepository(households);
  const sessionsRepository = makeFakeSessionsRepository();
  const repositories = {
    householdsRepository,
    householdInvitesRepository: makeFakeHouseholdInvitesRepository({ householdsRepository, sessionsRepository }),
    topicsRepository: makeFakeTopicsRepository({ householdsRepository }),
    deviceTokensRepository: makeFakeDeviceTokensRepository({ householdsRepository }),
    sessionsRepository,
  };
  return { ...repositories, householdAccessRepository: makeFakeHouseholdAccessRepository(repositories) };
});
