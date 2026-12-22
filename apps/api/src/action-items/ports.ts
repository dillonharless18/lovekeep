import type { HouseholdId, Result } from "@kin/shared";
import type { ActionItemAddition, HandAddedActionItem } from "./core";

export type ActionItemsRepository = {
  readonly addedByHand: (householdId: HouseholdId) => Promise<readonly HandAddedActionItem[]>;
  readonly add: (
    householdId: HouseholdId,
    addition: ActionItemAddition,
  ) => Promise<Result<void, "action-item-list-full">>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
