import { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import { makeFakeHouseholdAccessRepository, type FakeHouseholdAccessDeps } from "../households/fake-household-access-repository";
import { makeFakeHouseholdInvitesRepository } from "../households/fake-household-invites-repository";
import type { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeFakeTopicsRepository } from "../topics/fake-topics-repository";

export const householdAccessOnFakes = (
  householdsRepository: ReturnType<typeof makeFakeHouseholdsRepository>,
  shared: Partial<Omit<FakeHouseholdAccessDeps, "householdInvitesRepository">> = {},
) => {
  const sessionsRepository = makeFakeSessionsRepository();
  const householdInvitesRepository = makeFakeHouseholdInvitesRepository({ householdsRepository, sessionsRepository });
  const householdAccessRepository = makeFakeHouseholdAccessRepository({
    householdsRepository,
    householdInvitesRepository,
    topicsRepository: makeFakeTopicsRepository({ householdsRepository }),
    deviceTokensRepository: makeFakeDeviceTokensRepository({ householdsRepository }),
    sessionsRepository,
    ...shared,
  });
  return { householdAccessRepository, householdInvitesRepository };
};
