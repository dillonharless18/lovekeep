import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeSessionsRepository } from "./fake-sessions-repository";
import { sessionsExportSection, sessionsOwnerSubject } from "./household-data-subject";

describeHouseholdDataOwner(
  "Sessions over the in-memory fake",
  async () => sessionsOwnerSubject(makeFakeSessionsRepository()),
  sessionsExportSection,
);
