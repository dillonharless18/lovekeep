import type { HouseholdDataOwner } from "../households/ports";
import { toSummariesExport } from "./core";
import type { SummariesRepository } from "./ports";

export type SummariesDeps = {
  readonly summariesRepository: SummariesRepository;
};

export const makeSummaries = ({ summariesRepository }: SummariesDeps) => ({
  householdData: {
    module: "summaries",
    deleteHouseholdData: async (household) => summariesRepository.deleteFor(household.id),
    exportHouseholdData: async (household) => toSummariesExport(await summariesRepository.allFor(household.id)),
  } satisfies HouseholdDataOwner,
});

export type Summaries = ReturnType<typeof makeSummaries>;
