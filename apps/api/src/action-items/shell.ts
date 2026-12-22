import {
  err,
  ok,
  type ActionItemErrors,
  type ActionItemList,
  type ActionItemView,
  type NewActionItem,
  type Result,
} from "@kin/shared";
import type { Clock } from "../clock/ports";
import type { HouseholdDataOwner, HouseholdsRepository } from "../households/ports";
import type { IdGenerator } from "../ids/ports";
import type { Identity } from "../sessions/core";
import type { SummariesRepository } from "../summaries/ports";
import { addActionItem, afterActionItemStored, toActionItemList, toActionItemsExport } from "./core";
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

  return {
    listActionItemsFor: async (identity: Identity): Promise<Result<ActionItemList, ActionItemErrors["list"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const [fromMeetings, addedByHand] = await Promise.all([
        summariesRepository.actionItemsFor(household.id),
        actionItemsRepository.addedByHand(household.id),
      ]);
      return ok(toActionItemList({ fromMeetings, addedByHand }));
    },

    addActionItemFor: async (
      identity: Identity,
      actionItem: NewActionItem,
    ): Promise<Result<ActionItemView, ActionItemErrors["add"]>> => {
      const household = await householdsRepository.findByIdentity(identity);
      if (!household) return err("household-not-set-up");
      const added = addActionItem({
        household,
        addedByHand: await actionItemsRepository.addedByHand(household.id),
        id: idGenerator.newActionItemId(),
        now: clock.now(),
        actionItem,
      });
      if (!added.ok) return added;
      const stored = await actionItemsRepository.add(household.id, added.value);
      return afterActionItemStored(stored, added.value.actionItem);
    },

    householdData: {
      module: "actionItems",
      deleteHouseholdData: (household) => actionItemsRepository.deleteFor(household.id),
      exportHouseholdData: async (household) =>
        toActionItemsExport(await actionItemsRepository.addedByHand(household.id)),
    } satisfies HouseholdDataOwner,
  };
};

export type ActionItems = ReturnType<typeof makeActionItems>;
