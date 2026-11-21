import type { HouseholdDataOwners } from "../households/ports";
import type { Meetings } from "../meetings/shell";
import type { Scheduling } from "../scheduling/shell";
import type { Sessions } from "../sessions/shell";
import type { Topics } from "../topics/shell";

// The modules that keep Household data, each built by a composition root.
// A new data-owning module adds itself here and below; TypeScript then makes
// every composition root hand it over, so none can leave its data behind
// when a Household is deleted or out of an export.
export type DataOwningModules = {
  readonly sessions: Sessions;
  readonly topics: Topics;
  readonly scheduling: Scheduling;
  readonly meetings: Meetings;
};

// The order deletion reaches them (see deleteHouseholdFor):
//   1. beforeHousehold, in list order: every module holding the Household's
//      data. Topics, Meeting Schedule and the rest go here.
//   2. the Household and its Members.
//   3. afterHousehold: Sessions, last of all, so the person stays signed in
//      to retry until there's nothing left to reach.
export const householdDataOwners = (modules: DataOwningModules): HouseholdDataOwners => ({
  beforeHousehold: [
    modules.topics.householdData,
    modules.scheduling.householdData,
    modules.meetings.householdData,
  ],
  afterHousehold: [modules.sessions.householdData],
});
