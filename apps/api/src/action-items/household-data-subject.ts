import { ActionItemId } from "@kin/shared";
import { makeFakeClock } from "../clock/fake-clock";
import { memberIdOf } from "../households/core";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import { signedInMemberOfStored } from "../households/household-data-owner.stored-household";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import { makeFakeMeetingsRepository } from "../meetings/fake-meetings-repository";
import { makeFakeSummariesRepository } from "../summaries/fake-summaries-repository";
import type { ActionItemsRepository } from "./ports";
import { makeActionItems } from "./shell";

export const actionItemsExportSection: ExportSectionContract = { empty: { addedByHand: [], done: [], chosenOwners: [] } };

const aMeetingsActionItem = ActionItemId.parse("2a000000-0000-4000-8000-000000000001");

export const actionItemsOwnerSubject = (repositories: {
  readonly householdsRepository: HouseholdsRepository;
  readonly actionItemsRepository: ActionItemsRepository;
}): HouseholdDataOwnerSubject => {
  const { householdsRepository, actionItemsRepository } = repositories;
  const actionItems = makeActionItems({
    householdsRepository,
    actionItemsRepository,
    summariesRepository: makeFakeSummariesRepository({ meetingsRepository: makeFakeMeetingsRepository() }),
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(new Date("2026-11-20T09:30:00.000Z")),
  });

  return {
    owner: actionItems.householdData,
    privateEntries: "none",
    keepDataFor: async (household) => {
      const identity = await signedInMemberOfStored(householdsRepository, household);
      const owner = memberIdOf(household, identity);
      if (!owner) throw new Error("The signed-in Member belongs to the Household");
      const added = await actionItems.addActionItemFor(identity, { text: "Book the cabin", owner, dueOn: null });
      if (!added.ok) throw new Error(added.error);
      const done = await actionItems.markActionItemDoneFor(identity, added.value.id);
      if (!done.ok) throw new Error(done.error);
      const chosen = await actionItemsRepository.chooseOwner(household.id, { id: aMeetingsActionItem, memberId: owner });
      if (!chosen.ok) throw new Error(chosen.error);
    },
    holdsDataFor: async ({ id }) =>
      [
        ...(await actionItemsRepository.addedByHand(id)),
        ...(await actionItemsRepository.completions(id)),
        ...(await actionItemsRepository.chosenOwners(id)),
      ].length > 0,
  };
};
