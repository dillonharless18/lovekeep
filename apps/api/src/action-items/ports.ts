import type { ActionItemId, HouseholdId, Result } from "@kin/shared";
import type { ActionItemAddition, ActionItemCompletion, HandAddedActionItem } from "./core";

export type ActionItemsRepository = {
  readonly addedByHand: (householdId: HouseholdId) => Promise<readonly HandAddedActionItem[]>;
  readonly add: (
    householdId: HouseholdId,
    addition: ActionItemAddition,
  ) => Promise<Result<void, "too-many-action-items-added-by-hand">>;
  readonly completions: (householdId: HouseholdId) => Promise<readonly ActionItemCompletion[]>;
  readonly markDone: (householdId: HouseholdId, completion: ActionItemCompletion) => Promise<void>;
  readonly reopen: (householdId: HouseholdId, id: ActionItemId) => Promise<void>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
