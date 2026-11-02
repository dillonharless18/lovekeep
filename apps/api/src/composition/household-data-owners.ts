import type { HouseholdDataOwner } from "../households/ports";
import type { Sessions } from "../sessions/shell";

// The modules that keep Household data, each built by a composition root.
// A new data-owning module adds itself here and below; TypeScript then makes
// every composition root hand it over, so none can leave its data behind
// when a Household is deleted or out of an export.
export type DataOwningModules = {
  readonly sessions: Sessions;
};

// In the order deletion reaches them. Households itself goes last, after all
// of these (see deleteHouseholdFor).
export const householdDataOwners = (
  modules: DataOwningModules,
): readonly HouseholdDataOwner[] => [modules.sessions.householdData];
