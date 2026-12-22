import { err, ok, type HouseholdId } from "@kin/shared";
import type { HandAddedActionItem } from "./core";
import type { ActionItemsRepository } from "./ports";

export const makeFakeActionItemsRepository = (): ActionItemsRepository => {
  const lists = new Map<HouseholdId, readonly HandAddedActionItem[]>();
  const listOf = (householdId: HouseholdId) => lists.get(householdId) ?? [];

  return {
    addedByHand: async (householdId) => listOf(householdId),
    add: async (householdId, { actionItem, addedByHandAtMost }) => {
      if (listOf(householdId).length >= addedByHandAtMost) return err("too-many-action-items-added-by-hand");
      lists.set(householdId, [...listOf(householdId), actionItem]);
      return ok(undefined);
    },
    deleteFor: async (householdId) => {
      lists.delete(householdId);
    },
  };
};
