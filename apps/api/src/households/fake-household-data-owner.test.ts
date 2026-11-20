import { makeFakeHouseholdDataOwner } from "./fake-household-data-owner";
import { describeHouseholdDataOwner } from "./household-data-owner.shared-suite";

describeHouseholdDataOwner(
  "in-memory fake",
  async () => {
    const owner = makeFakeHouseholdDataOwner("notes");
    return {
      owner,
      keepDataFor: async (household) => owner.store(household.id, "Plan a weekend away"),
      holdsDataFor: async (household) => owner.holds(household.id) !== undefined,
      keepPrivateDataFor: async (household, author) => {
        if (!author.identity) throw new Error("Only a linked Member keeps private entries");
        owner.store(household.id, "Birthday surprise", { privateTo: author.identity });
      },
    };
  },
  { empty: [], keepsPrivateEntries: true },
);
