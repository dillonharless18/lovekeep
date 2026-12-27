import type { ActionItemId, HouseholdId, Result } from "@lovekeep/shared";
import type { ChosenOwner } from "../summaries/core";
import type { ActionItemAddition, ActionItemCompletion, ActionItemKind, ActionItemWriteOutcome, HandAddedActionItem } from "./core";

export type ActionItemsRepository = {
  readonly addedByHand: (householdId: HouseholdId) => Promise<readonly HandAddedActionItem[]>;
  readonly add: (
    householdId: HouseholdId,
    addition: ActionItemAddition,
  ) => Promise<Result<void, "too-many-action-items-added-by-hand">>;
  readonly replace: (householdId: HouseholdId, actionItem: HandAddedActionItem) => Promise<ActionItemWriteOutcome>;
  readonly remove: (householdId: HouseholdId, id: ActionItemId) => Promise<ActionItemWriteOutcome>;
  readonly completions: (householdId: HouseholdId) => Promise<readonly ActionItemCompletion[]>;
  readonly markDone: (
    householdId: HouseholdId,
    completion: ActionItemCompletion,
    kind: ActionItemKind,
  ) => Promise<ActionItemWriteOutcome>;
  readonly reopen: (householdId: HouseholdId, id: ActionItemId) => Promise<void>;
  readonly chosenOwners: (householdId: HouseholdId) => Promise<readonly ChosenOwner[]>;
  readonly chooseOwner: (householdId: HouseholdId, chosen: ChosenOwner) => Promise<Result<void, "member-not-in-household">>;
  readonly deleteFor: (householdId: HouseholdId) => Promise<void>;
};
