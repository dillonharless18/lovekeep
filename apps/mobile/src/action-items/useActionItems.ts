import { todayFor, type ActionItemId, type ActionItemList, type MemberId, type NewActionItem } from "@kin/shared";
import { useCallback, useState } from "react";
import { useDeps } from "../deps";
import { goneCountsAsRemoved, withAdded, withRemoved, withReplaced, type FailureAbout } from "../lists/core";
import { useListResource } from "../lists/useListResource";
import { useSession } from "../session/SessionProvider";
import {
  actionItemAdded,
  actionItemFrom,
  afterActionItemCallFailed,
  afterActionItemsLoadFailed,
  asOpen,
  atTheTopUnlessChangeShown,
  changeShown,
  groupedByOwner,
  isOwnedBy,
  withOwner,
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

  const [changeKind, setChangeKind] = useState<ActionItemChange["kind"]>();
  const [justAdded, setJustAdded] = useState<NewActionItem>();

  const list = useCallback(() => api.listActionItems(sessionToken), [api, sessionToken]);
  const { items, loadFailed, problem, question, busy, load, run, showProblem, clearProblem } = useListResource<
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

  const saveWhenValid = async (
    form: ActionItemForm,
    save: (actionItem: NewActionItem) => Promise<boolean>,
    about?: FailureAbout<ActionItemId>,
  ) => {
    const actionItem = actionItemFrom(form);
    if (actionItem.ok) return save(actionItem.value);
    showProblem(actionItem.error, about);
    return false;
  };

  const add = (form: ActionItemForm): Promise<boolean> => {
    setJustAdded(undefined);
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
    setJustAdded(undefined);
    const about = { kind: "item", id } as const;
    const saved = await saveWhenValid(
      form,
      (replacement) =>
        run(
          () => api.updateActionItem(sessionToken, id, replacement),
          (edited, current) => withReplaced(current, asOpen(edited)),
          about,
        ),
      about,
    );
    if (saved) question.keep();
    return saved;
  };

  const remove = async (id: ActionItemId): Promise<boolean> => {
    setJustAdded(undefined);
    return run(
      async () => goneCountsAsRemoved(await api.removeActionItem(sessionToken, id), "action-item-not-found"),
      (_, current) => withRemoved(current, id),
      { kind: "item", id },
    );
  };

  const setDone = (actionItem: ListedActionItem, done: boolean): Promise<boolean> => {
    setJustAdded(undefined);
    return run(
      () =>
        done
          ? api.markActionItemDone(sessionToken, actionItem.id)
          : api.reopenActionItem(sessionToken, actionItem.id),
      (_, current) => withReplaced(current, { ...actionItem, done }),
    );
  };

  const clearNotices = () => {
    clearProblem();
    setJustAdded(undefined);
  };

  const chooseOwner = async (actionItem: ListedActionItem, owner: MemberId): Promise<boolean> => {
    clearNotices();
    if (isOwnedBy(actionItem, owner)) return true;
    return run(
      () => api.chooseActionItemOwner(sessionToken, actionItem.id, owner),
      (_, current) => withReplaced(current, withOwner(actionItem, owner)),
    );
  };

  const startChange = ({ id, kind }: ActionItemChange) => {
    clearNotices();
    setChangeKind(kind);
    question.ask(id);
  };

  const keep = () => {
    clearNotices();
    question.keep();
  };

  const openChange = question.about && changeKind ? { id: question.about, kind: changeKind } : undefined;
  const change = changeShown(items, openChange);
  const { atTheTop, besideTheQuestion } = atTheTopUnlessChangeShown(change, { atTheTop: problem, besideTheQuestion: question.problem });

  return {
    items,
    clearProblem,
    groups: items && groupedByOwner(items, household),
    added: actionItemAdded(justAdded, household),
    today: todayFor(household, clock.now()),
    loadFailed,
    problem: atTheTop,
    change,
    question: { problem: besideTheQuestion, keep },
    startChange,
    busy,
    load,
    add,
    edit,
    remove,
    setDone,
    chooseOwner,
  };
};
