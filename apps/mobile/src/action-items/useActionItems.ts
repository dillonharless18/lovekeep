import { todayFor, type ActionItemId, type ActionItemList, type NewActionItem } from "@kin/shared";
import { useCallback, useState } from "react";
import { useDeps } from "../deps";
import { goneCountsAsRemoved, withAdded, withRemoved, withReplaced } from "../lists/core";
import { useListResource } from "../lists/useListResource";
import { useSession } from "../session/SessionProvider";
import {
  actionItemAdded,
  actionItemFrom,
  afterActionItemCallFailed,
  afterActionItemsLoadFailed,
  asOpen,
  changeShown,
  deletionCounts,
  groupedByOwner,
  type ActionItemCallError,
  type ActionItemChange,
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

  const [openChange, setOpenChange] = useState<ActionItemChange>();
  const [changeStartedAt, setChangeStartedAt] = useState(() => clock.now());
  const [lastCallWasTheChange, setLastCallWasTheChange] = useState(false);
  const [justAdded, setJustAdded] = useState<NewActionItem>();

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

  const beginCall = ({ isTheChange }: { readonly isTheChange: boolean }) => {
    setLastCallWasTheChange(isTheChange);
    setJustAdded(undefined);
  };

  const saveWhenValid = async (form: ActionItemForm, save: (actionItem: NewActionItem) => Promise<boolean>) => {
    const actionItem = actionItemFrom(form);
    if (actionItem.ok) return save(actionItem.value);
    showProblem(actionItem.error);
    return false;
  };

  const add = (form: ActionItemForm): Promise<boolean> => {
    beginCall({ isTheChange: false });
    return saveWhenValid(form, async (actionItem) => {
      const saved = await run(
        () => api.addActionItem(sessionToken, actionItem),
        (added, current) => withAdded(current, asOpen(added)),
      );
      if (saved) setJustAdded(actionItem);
      return saved;
    });
  };

  const edit = async (id: ActionItemId, form: ActionItemForm): Promise<boolean> => {
    beginCall({ isTheChange: true });
    const saved = await saveWhenValid(form, (replacement) =>
      run(
        () => api.updateActionItem(sessionToken, id, replacement),
        (edited, current) => withReplaced(current, asOpen(edited)),
      ),
    );
    if (saved) setOpenChange(undefined);
    return saved;
  };

  const remove = async (id: ActionItemId): Promise<boolean> => {
    if (!deletionCounts(changeStartedAt, clock.now())) return false;
    beginCall({ isTheChange: true });
    return run(
      async () => goneCountsAsRemoved(await api.removeActionItem(sessionToken, id), "action-item-not-found"),
      (_, current) => withRemoved(current, id),
    );
  };

  const setDone = (actionItem: ListedActionItem, done: boolean): Promise<boolean> => {
    beginCall({ isTheChange: false });
    return run(
      () =>
        done
          ? api.markActionItemDone(sessionToken, actionItem.id)
          : api.reopenActionItem(sessionToken, actionItem.id),
      (_, current) => withReplaced(current, { ...actionItem, done }),
    );
  };

  const startChange = (next: ActionItemChange | undefined) => {
    clearProblem();
    setJustAdded(undefined);
    setOpenChange(next);
    setChangeStartedAt(clock.now());
  };

  const change = changeShown(items, openChange);
  const problemIsBesideChange = change !== undefined && lastCallWasTheChange;

  return {
    groups: items && groupedByOwner(items, household),
    added: actionItemAdded(justAdded, household),
    today: todayFor(household, clock.now()),
    loadFailed,
    problem: problemIsBesideChange ? undefined : problem,
    changeProblem: problemIsBesideChange ? problem : undefined,
    change,
    startChange,
    busy,
    load,
    add,
    edit,
    remove,
    setDone,
  };
};
