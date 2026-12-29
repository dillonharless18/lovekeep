import type { ActionItems } from "../action-items/shell";
import type { Devices } from "../devices/shell";
import type { HouseholdInvites } from "../households/household-invites-shell";
import type { HouseholdDataOwner } from "../households/ports";
import type { ImportantDates } from "../important-dates/shell";
import type { Meetings } from "../meetings/shell";
import type { Reminders } from "../reminders/shell";
import type { Scheduling } from "../scheduling/shell";
import type { Summaries } from "../summaries/shell";
import type { Topics } from "../topics/shell";

export type DataOwningModules = {
  readonly topics: Topics;
  readonly scheduling: Scheduling;
  readonly summaries: Summaries;
  readonly actionItems: ActionItems;
  readonly meetings: Meetings;
  readonly reminders: Reminders;
  readonly importantDates: ImportantDates;
  readonly devices: Devices;
  readonly householdInvites: HouseholdInvites;
};

export const householdDataOwners = (modules: DataOwningModules): readonly HouseholdDataOwner[] => [
  modules.reminders.householdData,
  modules.householdInvites.householdData,
  modules.topics.householdData,
  modules.scheduling.householdData,
  modules.summaries.householdData,
  modules.actionItems.householdData,
  modules.meetings.householdData,
  modules.importantDates.householdData,
  modules.devices.householdData,
];
