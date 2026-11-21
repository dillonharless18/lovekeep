import type { HouseholdDataOwners } from "../households/ports";
import type { Meetings } from "../meetings/shell";
import type { Scheduling } from "../scheduling/shell";
import type { Sessions } from "../sessions/shell";
import type { Topics } from "../topics/shell";

export type DataOwningModules = {
  readonly sessions: Sessions;
  readonly topics: Topics;
  readonly scheduling: Scheduling;
  readonly meetings: Meetings;
};

export const householdDataOwners = (modules: DataOwningModules): HouseholdDataOwners => ({
  beforeHousehold: [
    modules.topics.householdData,
    modules.scheduling.householdData,
    modules.meetings.householdData,
  ],
  afterHousehold: [modules.sessions.householdData],
});
