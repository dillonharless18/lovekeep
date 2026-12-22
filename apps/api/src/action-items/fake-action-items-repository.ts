import { err, ok, type ActionItemId, type HouseholdId } from "@kin/shared";
import type { ActionItemCompletion, HandAddedActionItem } from "./core";
import type { ActionItemsRepository } from "./ports";

export const makeFakeActionItemsRepository = (): ActionItemsRepository => {
  const lists = new Map<HouseholdId, readonly HandAddedActionItem[]>();
  const done = new Map<HouseholdId, readonly ActionItemCompletion[]>();
  const listOf = (householdId: HouseholdId) => lists.get(householdId) ?? [];
  const doneOf = (householdId: HouseholdId) => done.get(householdId) ?? [];
  const isDone = (householdId: HouseholdId, id: ActionItemId) => doneOf(householdId).some((each) => each.id === id);
  const holds = (householdId: HouseholdId, id: ActionItemId) => listOf(householdId).some((each) => each.id === id);
  const reopen = (householdId: HouseholdId, id: ActionItemId) =>
    done.set(householdId, doneOf(householdId).filter((each) => each.id !== id));

  return {
    addedByHand: async (householdId) => listOf(householdId),
    add: async (householdId, { actionItem, openAddedByHandAtMost, addedByHandAtMost }) => {
      const stored = listOf(householdId);
      const open = stored.filter(({ id }) => !isDone(householdId, id));
      if (open.length >= openAddedByHandAtMost || stored.length >= addedByHandAtMost) {
        return err("too-many-action-items-added-by-hand");
      }
      lists.set(householdId, [...stored, actionItem]);
      return ok(undefined);
    },
    replace: async (householdId, { addedAt, ...changed }) => {
      if (!holds(householdId, changed.id)) return "missed";
      lists.set(householdId, listOf(householdId).map((each) => (each.id === changed.id ? { ...each, ...changed } : each)));
      return "matched";
    },
    remove: async (householdId, id) => {
      if (!holds(householdId, id)) return "missed";
      lists.set(householdId, listOf(householdId).filter((each) => each.id !== id));
      reopen(householdId, id);
      return "matched";
    },
    completions: async (householdId) => doneOf(householdId),
    markDone: async (householdId, completion, kind) => {
      if (kind === "added-by-hand" && !holds(householdId, completion.id)) return "missed";
      if (!isDone(householdId, completion.id)) done.set(householdId, [...doneOf(householdId), completion]);
      return "matched";
    },
    reopen: async (householdId, id) => {
      reopen(householdId, id);
    },
    deleteFor: async (householdId) => {
      done.delete(householdId);
      lists.delete(householdId);
    },
  };
};
