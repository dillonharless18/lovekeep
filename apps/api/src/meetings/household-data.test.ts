import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeMeetingsRepository } from "./fake-meetings-repository";
import { meetingsExportSection, meetingsOwnerSubject } from "./household-data-subject";

describeHouseholdDataOwner(
  "Meetings over the in-memory fake",
  async () =>
    meetingsOwnerSubject({
      meetingsRepository: makeFakeMeetingsRepository(),
      householdsRepository: makeFakeHouseholdsRepository(),
    }),
  meetingsExportSection,
);
