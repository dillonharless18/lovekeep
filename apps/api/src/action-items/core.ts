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
import type { ActionItem } from "../summaries/core";

export type HandAddedActionItem = NewActionItem & {
  readonly id: ActionItemId;
  readonly addedAt: Date;
};

const inOrderAdded = (addedByHand: readonly HandAddedActionItem[]): readonly HandAddedActionItem[] =>
  addedByHand.toSorted((a, b) => a.addedAt.getTime() - b.addedAt.getTime() || a.id.localeCompare(b.id));

export type HouseholdActionItems = {
  readonly fromMeetings: readonly ActionItem[];
  readonly addedByHand: readonly HandAddedActionItem[];
};

const toActionItemView = ({ id, text, owner, dueOn }: HandAddedActionItem): ActionItemView => ({
  id,
  text,
  owner: { kind: "member", memberId: owner },
  dueOn,
});

export const toActionItemList = ({ fromMeetings, addedByHand }: HouseholdActionItems): ActionItemList => ({
  actionItems: [...fromMeetings, ...inOrderAdded(addedByHand).map(toActionItemView)],
});

export type ActionItemAddition = {
  readonly actionItem: HandAddedActionItem;
  readonly addedByHandAtMost: number;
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
  if (addedByHand.length >= MAX_ACTION_ITEMS_ADDED_BY_HAND) return err("too-many-action-items-added-by-hand");
  return ok({
    actionItem: { ...actionItem, id, addedAt: now },
    addedByHandAtMost: MAX_ACTION_ITEMS_ADDED_BY_HAND,
  });
};

export const afterActionItemStored = (
  stored: Result<void, "too-many-action-items-added-by-hand">,
  actionItem: HandAddedActionItem,
): Result<ActionItemView, "too-many-action-items-added-by-hand"> => (stored.ok ? ok(toActionItemView(actionItem)) : stored);

export const toActionItemsExport = (addedByHand: readonly HandAddedActionItem[]): JsonValue => ({
  addedByHand: inOrderAdded(addedByHand).map((actionItem) => ({
    ...toActionItemView(actionItem),
    addedAt: actionItem.addedAt.toISOString(),
  })),
});
