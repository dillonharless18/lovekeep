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
  findActionItem,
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

export const makeActionItems = (deps: ActionItemsDeps) => {
  const { householdsRepository, summariesRepository, actionItemsRepository, idGenerator, clock } = deps;

  const kept = async (householdId: HouseholdId) => {
    const [addedByHand, completions] = await Promise.all([
      actionItemsRepository.addedByHand(householdId),
      actionItemsRepository.completions(householdId),
    ]);
    return { addedByHand, completions };
  };

  const load = async (householdId: HouseholdId): Promise<HouseholdActionItems> => {
    const [fromMeetings, keptHere] = await Promise.all([
      summariesRepository.actionItemsFor(householdId),
      kept(householdId),
    ]);
    return { fromMeetings, ...keptHere };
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
        ...(await kept(household.id)),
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
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const found = findActionItem(await load(household.id), id);
      if (!found.ok) return found;
      await actionItemsRepository.markDone(household.id, { id: found.value, doneAt: clock.now() });
      return ok(undefined);
    },

    reopenActionItemFor: async (
      identity: Identity,
      id: ActionItemId,
    ): Promise<Result<void, ActionItemErrors["reopen"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const found = findActionItem(await load(household.id), id);
      if (!found.ok) return found;
      await actionItemsRepository.reopen(household.id, found.value);
      return ok(undefined);
    },

    householdData: {
      module: "actionItems",
      deleteHouseholdData: (household) => actionItemsRepository.deleteFor(household.id),
      exportHouseholdData: async (household) => toActionItemsExport(await kept(household.id)),
    } satisfies HouseholdDataOwner,
  };
};

export type ActionItems = ReturnType<typeof makeActionItems>;
