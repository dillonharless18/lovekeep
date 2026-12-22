import {
  err,
  MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND,
  MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND,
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
import type { ActionItem, MeetingActionItems } from "../summaries/core";

export type HandAddedActionItem = NewActionItem & {
  readonly id: ActionItemId;
  readonly addedAt: Date;
};

export type ActionItemCompletion = {
  readonly id: ActionItemId;
  readonly doneAt: Date;
};

export type HouseholdActionItems = {
  readonly fromMeetings: readonly MeetingActionItems[];
  readonly addedByHand: readonly HandAddedActionItem[];
  readonly completions: readonly ActionItemCompletion[];
};

const oldestMeetingFirst = (fromMeetings: readonly MeetingActionItems[]): readonly ActionItem[] =>
  fromMeetings
    .toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime() || a.meetingId.localeCompare(b.meetingId))
    .flatMap(({ actionItems }) => actionItems);

const inOrderAdded = (addedByHand: readonly HandAddedActionItem[]): readonly HandAddedActionItem[] =>
  addedByHand.toSorted((a, b) => a.addedAt.getTime() - b.addedAt.getTime() || a.id.localeCompare(b.id));

const inOrderDone = (completions: readonly ActionItemCompletion[]): readonly ActionItemCompletion[] =>
  completions.toSorted((a, b) => a.doneAt.getTime() - b.doneAt.getTime() || a.id.localeCompare(b.id));

const openAmong = <T extends { readonly id: ActionItemId }>(
  actionItems: readonly T[],
  completions: readonly ActionItemCompletion[],
): readonly T[] => {
  const done = new Set(completions.map(({ id }) => id));
  return actionItems.filter(({ id }) => !done.has(id));
};

const toActionItemView = ({ id, text, owner, dueOn }: HandAddedActionItem): ActionItemView => ({
  id,
  text,
  owner: { kind: "member", memberId: owner },
  dueOn,
});

export const toActionItemList = ({
  fromMeetings,
  addedByHand,
  completions,
}: HouseholdActionItems): ActionItemList => ({
  actionItems: openAmong(
    [...oldestMeetingFirst(fromMeetings), ...inOrderAdded(addedByHand).map(toActionItemView)],
    completions,
  ),
});

export type ActionItemAddition = {
  readonly actionItem: HandAddedActionItem;
  readonly openAddedByHandAtMost: number;
  readonly addedByHandAtMost: number;
};

export const addActionItem = (input: {
  readonly household: Household;
  readonly addedByHand: readonly HandAddedActionItem[];
  readonly completions: readonly ActionItemCompletion[];
  readonly id: ActionItemId;
  readonly now: Date;
  readonly actionItem: NewActionItem;
}): Result<ActionItemAddition, Exclude<ActionItemErrors["add"], "household-not-set-up">> => {
  const { household, addedByHand, completions, id, now, actionItem } = input;
  if (!isMemberOf(household, actionItem.owner)) return err("member-not-in-household");
  if (
    openAmong(addedByHand, completions).length >= MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND ||
    addedByHand.length >= MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND
  ) {
    return err("too-many-action-items-added-by-hand");
  }
  return ok({
    actionItem: { ...actionItem, id, addedAt: now },
    openAddedByHandAtMost: MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND,
    addedByHandAtMost: MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND,
  });
};

export const afterActionItemStored = (
  stored: Result<void, "too-many-action-items-added-by-hand">,
  actionItem: HandAddedActionItem,
): Result<ActionItemView, "too-many-action-items-added-by-hand"> => (stored.ok ? ok(toActionItemView(actionItem)) : stored);

export const heldActionItemId = (
  { fromMeetings, addedByHand }: Pick<HouseholdActionItems, "fromMeetings" | "addedByHand">,
  id: ActionItemId,
): Result<ActionItemId, "action-item-not-found"> =>
  [...oldestMeetingFirst(fromMeetings), ...addedByHand].some((actionItem) => actionItem.id === id) ? ok(id) : err("action-item-not-found");

export const toActionItemsExport = ({
  addedByHand,
  completions,
}: Pick<HouseholdActionItems, "addedByHand" | "completions">): JsonValue => ({
  addedByHand: inOrderAdded(addedByHand).map((actionItem) => ({
    ...toActionItemView(actionItem),
    addedAt: actionItem.addedAt.toISOString(),
  })),
  done: inOrderDone(completions).map(({ id, doneAt }) => ({ id, doneAt: doneAt.toISOString() })),
});
