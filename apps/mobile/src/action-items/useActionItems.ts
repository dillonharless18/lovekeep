import { todayFor, type ActionItemList } from "@kin/shared";
import { useCallback } from "react";
import { useDeps } from "../deps";
import { withAdded, withReplaced } from "../lists/core";
import { useListResource } from "../lists/useListResource";
import { useSession } from "../session/SessionProvider";
import {
  actionItemFrom,
  afterActionItemCallFailed,
  afterActionItemsLoadFailed,
  asOpen,
  groupedByOwner,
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

  const list = useCallback(() => api.listActionItems(sessionToken), [api, sessionToken]);
  const { items, loadFailed, problem, busy, load, run, showProblem } = useListResource<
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

  const setDone = (actionItem: ListedActionItem, done: boolean): Promise<boolean> =>
    run(
      () =>
        done
          ? api.markActionItemDone(sessionToken, actionItem.id)
          : api.reopenActionItem(sessionToken, actionItem.id),
      (_, current) => withReplaced(current, { ...actionItem, done }),
    );

  return {
    groups: items && groupedByOwner(items, household),
    today: todayFor(household, clock.now()),
    loadFailed,
    problem,
    busy,
    load,
    add,
    setDone,
  };
};
