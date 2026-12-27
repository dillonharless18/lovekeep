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
  type ListedActionItemView,
  type MemberId,
  type NewActionItem,
  type Result,
} from "@lovekeep/shared";
import { isMemberOf, type Household } from "../households/core";
import { withChosenOwners, type ActionItem, type ChosenOwner, type MeetingActionItems } from "../summaries/core";

export type HandAddedActionItem = NewActionItem & {
  readonly id: ActionItemId;
  readonly addedAt: Date;
};

export type ActionItemCompletion = {
  readonly id: ActionItemId;
  readonly doneAt: Date;
};

export type ActionItemKind = "added-by-hand" | "from-a-meeting";

export type ActionItemWriteOutcome = "matched" | "missed";

export type HouseholdActionItems = {
  readonly fromMeetings: readonly MeetingActionItems[];
  readonly addedByHand: readonly HandAddedActionItem[];
  readonly completions: readonly ActionItemCompletion[];
  readonly chosenOwners: readonly ChosenOwner[];
};

const oldestMeetingFirst = (fromMeetings: readonly MeetingActionItems[]): readonly ActionItem[] =>
  fromMeetings
    .toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime() || a.meetingId.localeCompare(b.meetingId))
    .flatMap(({ actionItems }) => actionItems);

const inOrderAdded = (addedByHand: readonly HandAddedActionItem[]): readonly HandAddedActionItem[] =>
  addedByHand.toSorted((a, b) => a.addedAt.getTime() - b.addedAt.getTime() || a.id.localeCompare(b.id));

const inOrderDone = (completions: readonly ActionItemCompletion[]): readonly ActionItemCompletion[] =>
  completions.toSorted((a, b) => a.doneAt.getTime() - b.doneAt.getTime() || a.id.localeCompare(b.id));

const inOrderOfId = (chosenOwners: readonly ChosenOwner[]): readonly ChosenOwner[] =>
  chosenOwners.toSorted((a, b) => a.id.localeCompare(b.id));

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

const toListedByHand = (actionItem: HandAddedActionItem): ListedActionItemView => ({
  ...toActionItemView(actionItem),
  addedByHand: true,
});

export const toActionItemList = ({
  fromMeetings,
  addedByHand,
  completions,
  chosenOwners,
}: HouseholdActionItems): ActionItemList => ({
  actionItems: openAmong(
    [
      ...withChosenOwners(oldestMeetingFirst(fromMeetings), chosenOwners).map((actionItem) => ({ ...actionItem, addedByHand: false })),
      ...inOrderAdded(addedByHand).map(toListedByHand),
    ],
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
): Result<ListedActionItemView, "too-many-action-items-added-by-hand"> => (stored.ok ? ok(toListedByHand(actionItem)) : stored);

type HeldActionItems = Pick<HouseholdActionItems, "fromMeetings" | "addedByHand">;

export const heldActionItem = (
  { fromMeetings, addedByHand }: HeldActionItems,
  id: ActionItemId,
): Result<{ readonly id: ActionItemId; readonly kind: ActionItemKind }, "action-item-not-found"> => {
  const isIt = (actionItem: { readonly id: ActionItemId }) => actionItem.id === id;
  if (addedByHand.some(isIt)) return ok({ id, kind: "added-by-hand" });
  return oldestMeetingFirst(fromMeetings).some(isIt) ? ok({ id, kind: "from-a-meeting" }) : err("action-item-not-found");
};

const findAddedByHand = (
  held: HeldActionItems,
  id: ActionItemId,
): Result<HandAddedActionItem, "action-item-not-found" | "action-item-from-a-meeting"> => {
  const existing = held.addedByHand.find((actionItem) => actionItem.id === id);
  if (existing) return ok(existing);
  return heldActionItem(held, id).ok ? err("action-item-from-a-meeting") : err("action-item-not-found");
};

export const editActionItem = (
  input: HeldActionItems & {
    readonly household: Household;
    readonly id: ActionItemId;
    readonly replacement: NewActionItem;
  },
): Result<HandAddedActionItem, Exclude<ActionItemErrors["edit"], "household-not-set-up">> => {
  const { household, id, replacement } = input;
  const existing = findAddedByHand(input, id);
  if (!existing.ok) return existing;
  if (!isMemberOf(household, replacement.owner)) return err("member-not-in-household");
  return ok({ ...replacement, id, addedAt: existing.value.addedAt });
};

export const afterActionItemReplaced = (
  outcome: ActionItemWriteOutcome,
  actionItem: HandAddedActionItem,
): Result<ListedActionItemView, "action-item-not-found"> =>
  outcome === "matched" ? ok(toListedByHand(actionItem)) : err("action-item-not-found");

export const removeActionItem = (
  held: HeldActionItems,
  id: ActionItemId,
): Result<ActionItemId, Exclude<ActionItemErrors["remove"], "household-not-set-up">> => {
  const existing = findAddedByHand(held, id);
  return existing.ok ? ok(existing.value.id) : existing;
};

export const chooseActionItemOwner = (
  input: HeldActionItems & {
    readonly household: Household;
    readonly id: ActionItemId;
    readonly memberId: MemberId;
  },
): Result<ChosenOwner, Exclude<ActionItemErrors["chooseOwner"], "household-not-set-up">> => {
  const { household, id, memberId } = input;
  const held = heldActionItem(input, id);
  if (!held.ok) return held;
  if (held.value.kind === "added-by-hand") return err("action-item-added-by-hand");
  return isMemberOf(household, memberId) ? ok({ id, memberId }) : err("member-not-in-household");
};

export const afterActionItemFound = (outcome: ActionItemWriteOutcome): Result<void, "action-item-not-found"> =>
  outcome === "matched" ? ok(undefined) : err("action-item-not-found");

export const toActionItemsExport = ({
  addedByHand,
  completions,
  chosenOwners,
}: Pick<HouseholdActionItems, "addedByHand" | "completions" | "chosenOwners">): JsonValue => ({
  addedByHand: inOrderAdded(addedByHand).map((actionItem) => ({
    ...toActionItemView(actionItem),
    addedAt: actionItem.addedAt.toISOString(),
  })),
  done: inOrderDone(completions).map(({ id, doneAt }) => ({ id, doneAt: doneAt.toISOString() })),
  chosenOwners: inOrderOfId(chosenOwners).map(({ id, memberId }) => ({ id, memberId })),
});
