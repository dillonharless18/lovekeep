import { z } from "zod";
import { MemberId } from "./households";
import { AnalyzedActionItem } from "./meeting-analysis";
import { ActionItemView } from "./summaries";

export const MAX_OPEN_ACTION_ITEMS_ADDED_BY_HAND = 100;
export const MAX_STORED_ACTION_ITEMS_ADDED_BY_HAND = 1000;

export const NewActionItem = AnalyzedActionItem.extend({ owner: MemberId });
export type NewActionItem = z.infer<typeof NewActionItem>;

export const ActionItemOwnerChoice = z.strictObject({ owner: MemberId });
export type ActionItemOwnerChoice = z.infer<typeof ActionItemOwnerChoice>;

export const ListedActionItemView = ActionItemView.extend({ addedByHand: z.boolean() });
export type ListedActionItemView = z.infer<typeof ListedActionItemView>;

export const ActionItemList = z.object({
  actionItems: z.array(ListedActionItemView).readonly(),
});
export type ActionItemList = z.infer<typeof ActionItemList>;

export type ActionItemErrors = {
  readonly list: "household-not-set-up";
  readonly add: "household-not-set-up" | "member-not-in-household" | "too-many-action-items-added-by-hand";
  readonly edit:
    | "household-not-set-up"
    | "action-item-not-found"
    | "action-item-from-a-meeting"
    | "member-not-in-household";
  readonly remove: "household-not-set-up" | "action-item-not-found" | "action-item-from-a-meeting";
  readonly chooseOwner:
    | "household-not-set-up"
    | "action-item-not-found"
    | "action-item-added-by-hand"
    | "member-not-in-household";
  readonly markDone: "household-not-set-up" | "action-item-not-found";
  readonly reopen: "household-not-set-up" | "action-item-not-found";
};
