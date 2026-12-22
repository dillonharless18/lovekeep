import { z } from "zod";
import { MemberId } from "./households";
import { AnalyzedActionItem, MAX_ANALYSIS_ITEM_LENGTH } from "./meeting-analysis";
import { ActionItemView } from "./summaries";

export const MAX_ACTION_ITEM_LENGTH = MAX_ANALYSIS_ITEM_LENGTH;
export const MAX_ACTION_ITEMS_ADDED_BY_HAND = 100;

export const NewActionItem = AnalyzedActionItem.extend({ owner: MemberId });
export type NewActionItem = z.infer<typeof NewActionItem>;

export const ActionItemList = z.object({
  actionItems: z.array(ActionItemView).readonly(),
});
export type ActionItemList = z.infer<typeof ActionItemList>;

export type ActionItemErrors = {
  readonly list: "household-not-set-up";
  readonly add: "household-not-set-up" | "member-not-in-household" | "action-item-list-full";
};
