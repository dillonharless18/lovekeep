import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeTopicsRepository } from "./fake-topics-repository";
import { topicsExportSection, topicsOwnerSubject } from "./household-data-subject";

describeHouseholdDataOwner(
  "Topics over the in-memory fakes",
  async () =>
    topicsOwnerSubject({
      householdsRepository: makeFakeHouseholdsRepository(),
      topicsRepository: makeFakeTopicsRepository(),
    }),
  topicsExportSection,
);
