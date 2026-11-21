import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeImportantDatesRepository } from "./fake-important-dates-repository";
import { importantDatesExportSection, importantDatesOwnerSubject } from "./household-data-subject";

describeHouseholdDataOwner(
  "ImportantDates over the in-memory fakes",
  async () =>
    importantDatesOwnerSubject({
      householdsRepository: makeFakeHouseholdsRepository(),
      importantDatesRepository: makeFakeImportantDatesRepository(),
    }),
  importantDatesExportSection,
);
