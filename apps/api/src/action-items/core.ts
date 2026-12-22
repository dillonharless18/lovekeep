import {
  err,
  MAX_ACTION_ITEMS_ADDED_BY_HAND,
  ok,
  type ActionItemErrors,
  type ActionItemId,
  type ActionItemList,
  type ActionItemView,
  type JsonValue,
  type NewActionItem,
  type Result,
} from "@kin/shared";
import { isMemberOf, type Household } from "../households/core";

export type HandAddedActionItem = NewActionItem & {
  readonly id: ActionItemId;
  readonly addedAt: Date;
};

const toActionItemView = ({ id, text, owner, dueOn }: HandAddedActionItem): ActionItemView => ({
  id,
  text,
  owner: { kind: "member", memberId: owner },
  dueOn,
});

export const toActionItemList = (addedByHand: readonly HandAddedActionItem[]): ActionItemList => ({
  actionItems: addedByHand.map(toActionItemView),
});

export type ActionItemAddition = {
  readonly actionItem: HandAddedActionItem;
  readonly listHoldsAtMost: number;
};

export const addActionItem = (input: {
  readonly household: Household;
  readonly addedByHand: readonly HandAddedActionItem[];
  readonly id: ActionItemId;
  readonly now: Date;
  readonly actionItem: NewActionItem;
}): Result<ActionItemAddition, Exclude<ActionItemErrors["add"], "household-not-set-up">> => {
  const { household, addedByHand, id, now, actionItem } = input;
  if (!isMemberOf(household, actionItem.owner)) return err("member-not-in-household");
  if (addedByHand.length >= MAX_ACTION_ITEMS_ADDED_BY_HAND) return err("action-item-list-full");
  return ok({
    actionItem: { ...actionItem, id, addedAt: now },
    listHoldsAtMost: MAX_ACTION_ITEMS_ADDED_BY_HAND,
  });
};

export const afterActionItemStored = (
  stored: Result<void, "action-item-list-full">,
  actionItem: HandAddedActionItem,
): Result<ActionItemView, "action-item-list-full"> => (stored.ok ? ok(toActionItemView(actionItem)) : stored);

export const toActionItemsExport = (addedByHand: readonly HandAddedActionItem[]): JsonValue => ({
  addedByHand: addedByHand.map((actionItem) => ({
    ...toActionItemView(actionItem),
    addedAt: actionItem.addedAt.toISOString(),
  })),
});
