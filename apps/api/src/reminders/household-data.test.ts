import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeRemindersRepository } from "./fake-reminders-repository";
import { remindersExportSection, remindersOwnerSubject } from "./household-data-subject";

describeHouseholdDataOwner(
  "Reminders over the in-memory fake",
  async () =>
    remindersOwnerSubject({
      remindersRepository: makeFakeRemindersRepository(),
      householdsRepository: makeFakeHouseholdsRepository(),
    }),
  remindersExportSection,
);
