import type { TopicId, TopicInbox, TopicView } from "@lovekeep/shared";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { useDeps } from "../deps";
import { youAndPartner } from "../household/core";
import { withAdded, withRemoved, withReplaced } from "../lists/core";
import { useListResource, type ListQuestionState } from "../lists/useListResource";
import { useRefreshOnReturn } from "../loading/useRefreshOnReturn";
import { useHousehold, useSession } from "../session/SessionProvider";
import {
  afterTopicCallFailed,
  afterTopicsLoadFailed,
  orderAfterMoving,
  topicAdded,
  topicFrom,
  type ListTopicsError,
  type TopicAdded,
  type TopicCallError,
  type TopicForm,
  type TopicProblem,
  type TopicSave,
} from "./core";

export type TopicInboxState = {
  readonly topics: readonly TopicView[] | undefined;
  readonly loadFailed: boolean;
  readonly problem: TopicProblem | undefined;
  readonly addingProblem: TopicProblem | undefined;
  readonly added: TopicAdded | undefined;
  readonly question: ListQuestionState<TopicId, TopicProblem>;
  readonly busy: boolean;
  readonly load: () => Promise<void>;
  readonly add: (form: TopicForm) => Promise<boolean>;
  readonly edit: (id: TopicId, save: TopicSave) => Promise<boolean>;
  readonly remove: (id: TopicId) => Promise<boolean>;
  readonly move: (id: TopicId, direction: "up" | "down") => Promise<boolean>;
};

const topicsIn = (inbox: TopicInbox) => inbox.topics;

export const useTopicInbox = (): TopicInboxState => {
  const { api } = useDeps();
  const { state } = useSession();
  if (state.status !== "ready") throw new Error(`Topic Inbox used while ${state.status}`);
  const { sessionToken } = state;
  const household = useHousehold();
  const { you } = youAndPartner(household);

  const list = useCallback(() => api.listTopics(sessionToken), [api, sessionToken]);
  const inbox = useListResource<TopicView, TopicInbox, TopicProblem, ListTopicsError, TopicCallError>({
    list,
    itemsIn: topicsIn,
    afterLoadFailed: afterTopicsLoadFailed,
    afterCallFailed: afterTopicCallFailed,
  });
  const { refresh, run, showProblem, clearProblem } = inbox;
  useRefreshOnReturn(refresh, "already-loaded");
  const topics = inbox.items;

  const [addedId, setAddedId] = useState<TopicId>();
  const departures = useRef(0);
  useFocusEffect(
    useCallback(
      () => () => {
        departures.current += 1;
        setAddedId(undefined);
      },
      [],
    ),
  );

  const add = useCallback(
    async (form: TopicForm) => {
      setAddedId(undefined);
      const topic = topicFrom(form, you.id);
      if (!topic.ok) {
        showProblem(topic.error, { kind: "adding" });
        return false;
      }
      const departuresBefore = departures.current;
      return run(
        async () => {
          const added = await api.addTopic(sessionToken, topic.value);
          if (added.ok && departures.current === departuresBefore) setAddedId(added.value.id);
          return added;
        },
        (added, current) => withAdded(current, added),
        { kind: "adding" },
      );
    },
    [api, run, sessionToken, showProblem, you.id],
  );

  const edit = useCallback(
    async (id: TopicId, save: TopicSave) => {
      switch (save.kind) {
        case "nothing-to-send":
          clearProblem();
          return true;
        case "refused":
          showProblem(save.problem);
          return false;
        case "send":
          return run(() => api.updateTopic(sessionToken, id, save.changes), (edited, current) =>
            withReplaced(current, edited),
          );
      }
    },
    [api, clearProblem, run, sessionToken, showProblem],
  );

  const remove = useCallback(
    (id: TopicId) =>
      run(() => api.removeTopic(sessionToken, id), (_, current) => withRemoved(current, id), { kind: "item", id }),
    [api, run, sessionToken],
  );

  const move = useCallback(
    async (id: TopicId, direction: "up" | "down") => {
      const order = orderAfterMoving(topics ?? [], id, direction);
      if (!order) return false;
      return run(() => api.reorderTopics(sessionToken, order), (reordered) => reordered.topics);
    },
    [api, run, sessionToken, topics],
  );

  return {
    topics,
    loadFailed: inbox.loadFailed,
    problem: inbox.problem,
    addingProblem: inbox.addingProblem,
    added: topicAdded(topics, addedId, household),
    question: inbox.question,
    busy: inbox.busy,
    load: inbox.load,
    add,
    edit,
    remove,
    move,
  };
};
