import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeTopicsRepository } from "./fake-topics-repository";
import { topicsExportSection, topicsOwnerSubject } from "./household-data-subject";

describeHouseholdDataOwner(
  "Topics over the in-memory fakes",
  async () => {
    const householdsRepository = makeFakeHouseholdsRepository();
    return topicsOwnerSubject({ householdsRepository, topicsRepository: makeFakeTopicsRepository({ householdsRepository }) });
  },
  topicsExportSection,
);
