import { makeFakeSessionsRepository } from "../sessions/fake-sessions-repository";
import { makeFakeHouseholdInvitesRepository } from "./fake-household-invites-repository";
import { makeFakeHouseholdsRepository } from "./fake-households-repository";
import { describeHouseholdDataOwner } from "./household-data-owner.shared-suite";
import { waitingJoinsExportSection, waitingJoinsOwnerSubject } from "./waiting-joins-data-subject";

describeHouseholdDataOwner(
  "waiting joins over the in-memory fakes",
  async () => {
    const householdsRepository = makeFakeHouseholdsRepository();
    const sessionsRepository = makeFakeSessionsRepository();
    return waitingJoinsOwnerSubject({
      householdsRepository,
      householdInvitesRepository: makeFakeHouseholdInvitesRepository({ householdsRepository, sessionsRepository }),
      sessionsRepository,
    });
  },
  waitingJoinsExportSection,
);
