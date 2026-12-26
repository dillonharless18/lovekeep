import {
  err,
  ok,
  type ActionItemErrors,
  type ActionItemId,
  type ActionItemList,
  type HouseholdId,
  type ListedActionItemView,
  type MemberId,
  type NewActionItem,
  type Result,
} from "@lovekeep/shared";
import type { Clock } from "../clock/ports";
import type { Household } from "../households/core";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import type { SummariesRepository } from "../summaries/ports";
import {
  addActionItem,
  afterActionItemFound,
  afterActionItemReplaced,
  afterActionItemStored,
  chooseActionItemOwner,
  editActionItem,
  heldActionItem,
  removeActionItem,
  toActionItemList,
  toActionItemsExport,
  type ActionItemKind,
  type HouseholdActionItems,
} from "./core";
import type { ActionItemsRepository } from "./ports";

export type ActionItemsDeps = {
  readonly householdsRepository: Pick<HouseholdsRepository, "findByIdentity">;
  readonly summariesRepository: Pick<SummariesRepository, "actionItemsFor">;
  readonly actionItemsRepository: ActionItemsRepository;
  readonly idGenerator: Pick<IdGenerator, "newActionItemId">;
  readonly clock: Clock;
};

type LoadedActionItems = HouseholdActionItems & { readonly household: Household };

type HeldActionItem = {
  readonly householdId: HouseholdId;
  readonly id: ActionItemId;
  readonly kind: ActionItemKind;
};

export const makeActionItems = (deps: ActionItemsDeps) => {
  const { householdsRepository, summariesRepository, actionItemsRepository, idGenerator, clock } = deps;

  const loadAddedByHandAndDone = async (householdId: HouseholdId) => {
    const [addedByHand, completions] = await Promise.all([
      actionItemsRepository.addedByHand(householdId),
      actionItemsRepository.completions(householdId),
    ]);
    return { addedByHand, completions };
  };

  const loadStored = async (householdId: HouseholdId) => {
    const [addedByHandAndDone, chosenOwners] = await Promise.all([
      loadAddedByHandAndDone(householdId),
      actionItemsRepository.chosenOwners(householdId),
    ]);
    return { ...addedByHandAndDone, chosenOwners };
  };

  const loadFor = async (identity: Identity): Promise<Result<LoadedActionItems, "household-not-set-up">> => {
    const household = await householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");
    const [fromMeetings, stored] = await Promise.all([
      summariesRepository.actionItemsFor(household.id),
      loadStored(household.id),
    ]);
    return ok({ household, fromMeetings, ...stored });
  };

  const loadHeldActionItem = async (
    identity: Identity,
    id: ActionItemId,
  ): Promise<Result<HeldActionItem, ActionItemErrors["markDone" | "reopen"]>> => {
    const loaded = await loadFor(identity);
    if (!loaded.ok) return loaded;
    const held = heldActionItem(loaded.value, id);
    return held.ok ? ok({ householdId: loaded.value.household.id, ...held.value }) : held;
  };

  return {
    listActionItemsFor: async (identity: Identity): Promise<Result<ActionItemList, ActionItemErrors["list"]>> => {
      const loaded = await loadFor(identity);
      return loaded.ok ? ok(toActionItemList(loaded.value)) : loaded;
    },

    addActionItemFor: async (
      identity: Identity,
      actionItem: NewActionItem,
    ): Promise<Result<ListedActionItemView, ActionItemErrors["add"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const added = addActionItem({
        household,
        ...(await loadAddedByHandAndDone(household.id)),
        id: idGenerator.newActionItemId(),
        now: clock.now(),
        actionItem,
      });
      if (!added.ok) return added;
      const stored = await actionItemsRepository.add(household.id, added.value);
      return afterActionItemStored(stored, added.value.actionItem);
    },

    editActionItemFor: async (
      identity: Identity,
      id: ActionItemId,
      replacement: NewActionItem,
    ): Promise<Result<ListedActionItemView, ActionItemErrors["edit"]>> => {
      const loaded = await loadFor(identity);
      if (!loaded.ok) return loaded;
      const edited = editActionItem({ ...loaded.value, id, replacement });
      if (!edited.ok) return edited;
      const outcome = await actionItemsRepository.replace(loaded.value.household.id, edited.value);
      return afterActionItemReplaced(outcome, edited.value);
    },

    removeActionItemFor: async (
      identity: Identity,
      id: ActionItemId,
    ): Promise<Result<void, ActionItemErrors["remove"]>> => {
      const loaded = await loadFor(identity);
      if (!loaded.ok) return loaded;
      const removed = removeActionItem(loaded.value, id);
      if (!removed.ok) return removed;
      return afterActionItemFound(await actionItemsRepository.remove(loaded.value.household.id, removed.value));
    },

    chooseActionItemOwnerFor: async (
      identity: Identity,
      id: ActionItemId,
      memberId: MemberId,
    ): Promise<Result<void, ActionItemErrors["chooseOwner"]>> => {
      const loaded = await loadFor(identity);
      if (!loaded.ok) return loaded;
      const chosen = chooseActionItemOwner({ ...loaded.value, id, memberId });
      if (!chosen.ok) return chosen;
      return actionItemsRepository.chooseOwner(loaded.value.household.id, chosen.value);
    },

    markActionItemDoneFor: async (
      identity: Identity,
      id: ActionItemId,
    ): Promise<Result<void, ActionItemErrors["markDone"]>> => {
      const held = await loadHeldActionItem(identity, id);
      if (!held.ok) return held;
      const { householdId, kind } = held.value;
      return afterActionItemFound(
        await actionItemsRepository.markDone(householdId, { id: held.value.id, doneAt: clock.now() }, kind),
      );
    },

    reopenActionItemFor: async (
      identity: Identity,
      id: ActionItemId,
    ): Promise<Result<void, ActionItemErrors["reopen"]>> => {
      const held = await loadHeldActionItem(identity, id);
      if (!held.ok) return held;
      await actionItemsRepository.reopen(held.value.householdId, held.value.id);
      return ok(undefined);
    },

    householdData: {
      module: "actionItems",
      deleteHouseholdData: (household) => actionItemsRepository.deleteFor(household.id),
      exportHouseholdData: async (household) => toActionItemsExport(await loadStored(household.id)),
    } satisfies HouseholdDataOwner,
  };
};

export type ActionItems = ReturnType<typeof makeActionItems>;
