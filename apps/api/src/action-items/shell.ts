import {
  err,
  ok,
  type ActionItemErrors,
  type ActionItemId,
  type ActionItemList,
  type ActionItemView,
  type HouseholdId,
  type NewActionItem,
  type Result,
} from "@kin/shared";
import type { Clock } from "../clock/ports";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import type { SummariesRepository } from "../summaries/ports";
import {
  addActionItem,
  afterActionItemStored,
  heldActionItemId,
  toActionItemList,
  toActionItemsExport,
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

type HeldActionItem = { readonly householdId: HouseholdId; readonly id: ActionItemId };

export const makeActionItems = (deps: ActionItemsDeps) => {
  const { householdsRepository, summariesRepository, actionItemsRepository, idGenerator, clock } = deps;

  const loadAddedByHandAndDone = async (householdId: HouseholdId) => {
    const [addedByHand, completions] = await Promise.all([
      actionItemsRepository.addedByHand(householdId),
      actionItemsRepository.completions(householdId),
    ]);
    return { addedByHand, completions };
  };

  const load = async (householdId: HouseholdId): Promise<HouseholdActionItems> => {
    const [fromMeetings, addedByHandAndDone] = await Promise.all([
      summariesRepository.actionItemsFor(householdId),
      loadAddedByHandAndDone(householdId),
    ]);
    return { fromMeetings, ...addedByHandAndDone };
  };

  const loadHeldActionItem = async (
    identity: Identity,
    id: ActionItemId,
  ): Promise<Result<HeldActionItem, ActionItemErrors["markDone" | "reopen"]>> => {
    const household = await householdsRepository.findByIdentity(identity);
    if (!household) return err("household-not-set-up");
    const held = heldActionItemId(await load(household.id), id);
    return held.ok ? ok({ householdId: household.id, id: held.value }) : held;
  };

  return {
    listActionItemsFor: async (identity: Identity): Promise<Result<ActionItemList, ActionItemErrors["list"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      return ok(toActionItemList(await load(household.id)));
    },

    addActionItemFor: async (
      identity: Identity,
      actionItem: NewActionItem,
    ): Promise<Result<ActionItemView, ActionItemErrors["add"]>> => {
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

    markActionItemDoneFor: async (
      identity: Identity,
      id: ActionItemId,
    ): Promise<Result<void, ActionItemErrors["markDone"]>> => {
      const held = await loadHeldActionItem(identity, id);
      if (!held.ok) return held;
      await actionItemsRepository.markDone(held.value.householdId, { id: held.value.id, doneAt: clock.now() });
      return ok(undefined);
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
      exportHouseholdData: async (household) => toActionItemsExport(await loadAddedByHandAndDone(household.id)),
    } satisfies HouseholdDataOwner,
  };
};

export type ActionItems = ReturnType<typeof makeActionItems>;
