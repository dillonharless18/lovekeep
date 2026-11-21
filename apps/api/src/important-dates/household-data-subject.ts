import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import type {
  ExportSectionContract,
  HouseholdDataOwnerSubject,
} from "../households/household-data-owner.shared-suite";
import type { HouseholdsRepository } from "../households/ports";
import { makeFakeIdGenerator } from "../ids/fake-id-generator";
import type { ImportantDatesRepository } from "./ports";
import { makeImportantDates } from "./shell";

export const importantDatesExportSection: ExportSectionContract = { empty: [] };

export const importantDatesOwnerSubject = (repositories: {
  readonly householdsRepository: HouseholdsRepository;
  readonly importantDatesRepository: ImportantDatesRepository;
}): HouseholdDataOwnerSubject => {
  const { householdsRepository, importantDatesRepository } = repositories;
  const importantDates = makeImportantDates({
    households: householdsRepository,
    importantDatesRepository,
    idGenerator: makeFakeIdGenerator(),
    clock: makeFakeClock(new Date("2026-11-20T09:30:00.000Z")),
  });

  return {
    owner: importantDates.householdData,
    keepDataFor: async (household: Household) => {
      const identity = household.members.find((member) => member.identity)?.identity;
      if (!identity) throw new Error("A Household needs a linked Member to add ImportantDates");
      if (!(await householdsRepository.findByIdentity(identity))) {
        const created = await householdsRepository.create(household);
        if (!created.ok) throw new Error(created.error);
      }
      const added = await importantDates.addImportantDateFor(identity, {
        kind: "birthday",
        title: "Mom",
        month: 3,
        day: 3,
      });
      if (!added.ok) throw new Error(added.error);
    },
    privateEntries: "none",
    holdsDataFor: async (household) =>
      (await importantDatesRepository.importantDatesOf(household.id)).length > 0,
  };
};
