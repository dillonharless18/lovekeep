import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { describeHouseholdDataOwner } from "../households/household-data-owner.shared-suite";
import { makeFakeActionItemsRepository } from "./fake-action-items-repository";
import { actionItemsExportSection, actionItemsOwnerSubject } from "./household-data-subject";

describeHouseholdDataOwner(
  "ActionItems over the in-memory fakes",
  async () => {
    const householdsRepository = makeFakeHouseholdsRepository();
    return actionItemsOwnerSubject({
      householdsRepository,
      actionItemsRepository: makeFakeActionItemsRepository({ householdsRepository }),
    });
  },
  actionItemsExportSection,
);
