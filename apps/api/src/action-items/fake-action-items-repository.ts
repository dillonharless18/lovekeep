import { err, ok, type HouseholdId } from "@kin/shared";
import type { HandAddedActionItem } from "./core";
import type { ActionItemsRepository } from "./ports";

export const makeFakeActionItemsRepository = (): ActionItemsRepository => {
  const lists = new Map<HouseholdId, readonly HandAddedActionItem[]>();
  const listOf = (householdId: HouseholdId) => lists.get(householdId) ?? [];

  return {
    addedByHand: async (householdId) =>
      listOf(householdId).toSorted((one, other) => one.addedAt.getTime() - other.addedAt.getTime()),
    add: async (householdId, { actionItem, listHoldsAtMost }) => {
      if (listOf(householdId).length >= listHoldsAtMost) return err("action-item-list-full");
      lists.set(householdId, [...listOf(householdId), actionItem]);
      return ok(undefined);
    },
    deleteFor: async (householdId) => {
      lists.delete(householdId);
    },
  };
};
