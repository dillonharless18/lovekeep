import { todayFor, type ActionItemId, type ActionItemList } from "@kin/shared";
import { useCallback, useState } from "react";
import { useDeps } from "../deps";
import { goneCountsAsRemoved, withAdded, withRemoved, withReplaced } from "../lists/core";
import { useListResource } from "../lists/useListResource";
import { useSession } from "../session/SessionProvider";
import {
  actionItemFrom,
  afterActionItemCallFailed,
  afterActionItemsLoadFailed,
  asOpen,
  groupedByOwner,
  isListed,
  type ActionItemCallError,
  type ActionItemForm,
  type ActionItemProblem,
  type ListActionItemsError,
  type ListedActionItem,
} from "./core";

const openActionItemsIn = (listed: ActionItemList) => listed.actionItems.map(asOpen);

export const useActionItems = () => {
  const { api, clock } = useDeps();
  const { state } = useSession();
  if (state.status !== "ready") throw new Error(`ActionItems used while ${state.status}`);
  const { sessionToken, household } = state;

  const [changedId, setChangedId] = useState<ActionItemId>();

  const list = useCallback(() => api.listActionItems(sessionToken), [api, sessionToken]);
  const { items, loadFailed, problem, busy, load, run, showProblem, clearProblem } = useListResource<
    ListedActionItem,
    ActionItemList,
    ActionItemProblem,
    ListActionItemsError,
    ActionItemCallError
  >({
    list,
    itemsIn: openActionItemsIn,
    afterLoadFailed: afterActionItemsLoadFailed,
    afterCallFailed: afterActionItemCallFailed,
  });

  const add = async (form: ActionItemForm): Promise<boolean> => {
    setChangedId(undefined);
    const actionItem = actionItemFrom(form);
    if (!actionItem.ok) {
      showProblem(actionItem.error);
      return false;
    }
    return run(
      () => api.addActionItem(sessionToken, actionItem.value),
      (added, current) => withAdded(current, asOpen(added)),
    );
  };

  const edit = async (id: ActionItemId, form: ActionItemForm): Promise<boolean> => {
    setChangedId(id);
    const replacement = actionItemFrom(form);
    if (!replacement.ok) {
      showProblem(replacement.error);
      return false;
    }
    return run(
      () => api.updateActionItem(sessionToken, id, replacement.value),
      (edited, current) => withReplaced(current, asOpen(edited)),
    );
  };

  const remove = (id: ActionItemId): Promise<boolean> => {
    setChangedId(id);
    return run(
      async () => goneCountsAsRemoved(await api.removeActionItem(sessionToken, id), "action-item-not-found"),
      (_, current) => withRemoved(current, id),
    );
  };

  const setDone = (actionItem: ListedActionItem, done: boolean): Promise<boolean> => {
    setChangedId(undefined);
    return run(
      () =>
        done
          ? api.markActionItemDone(sessionToken, actionItem.id)
          : api.reopenActionItem(sessionToken, actionItem.id),
      (_, current) => withReplaced(current, { ...actionItem, done }),
    );
  };

  const problemIsBesideChange = isListed(items, changedId);

  return {
    groups: items && groupedByOwner(items, household),
    today: todayFor(household, clock.now()),
    loadFailed,
    problem: problemIsBesideChange ? undefined : problem,
    changeProblem: problemIsBesideChange ? problem : undefined,
    clearProblem,
    busy,
    load,
    add,
    edit,
    remove,
    setDone,
  };
};
