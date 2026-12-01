import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeFakeSummariesRepository } from "./fake-summaries-repository";
import { summariesExportSection, summariesOwnerSubject } from "./household-data-subject";

describeHouseholdDataOwner(
  "Summaries over the in-memory fakes",
  async () => {
    const meetingsRepository = makeFakeMeetingsRepository();
    return summariesOwnerSubject({
      householdsRepository: makeFakeHouseholdsRepository(),
      meetingsRepository,
      summariesRepository: makeFakeSummariesRepository({ meetingsRepository }),
    });
  },
  summariesExportSection,
);
