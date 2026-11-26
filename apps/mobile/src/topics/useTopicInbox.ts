import type { TopicId, TopicInbox, TopicView } from "@kin/shared";
import { useCallback } from "react";
import { useDeps } from "../deps";
import { withAdded, withRemoved, withReplaced } from "../lists/core";
import { useListResource } from "../lists/useListResource";
import { useSession } from "../session/SessionProvider";
import {
  afterTopicCallFailed,
  afterTopicsLoadFailed,
  orderAfterMoving,
  topicChangesFrom,
  topicFrom,
  type ListTopicsError,
  type TopicCallError,
  type TopicProblem,
} from "./core";

export type TopicInboxState = {
  readonly topics: readonly TopicView[] | undefined;
  readonly loadFailed: boolean;
  readonly problem: TopicProblem | undefined;
  readonly busy: boolean;
  readonly load: () => Promise<void>;
  readonly add: (text: string, isPrivate: boolean) => Promise<boolean>;
  readonly edit: (topic: TopicView, text: string, isPrivate: boolean) => Promise<boolean>;
  readonly remove: (id: TopicId) => Promise<boolean>;
  readonly move: (id: TopicId, direction: "up" | "down") => Promise<boolean>;
};

const topicsIn = (inbox: TopicInbox) => inbox.topics;

export const useTopicInbox = (): TopicInboxState => {
  const { api } = useDeps();
  const { state, clearSavedHousehold } = useSession();
  if (state.status !== "ready") throw new Error(`Topic Inbox used while ${state.status}`);
  const { sessionToken } = state;

  const list = useCallback(() => api.listTopics(sessionToken), [api, sessionToken]);
  const inbox = useListResource<TopicView, TopicInbox, TopicProblem, ListTopicsError, TopicCallError>({
    list,
    itemsIn: topicsIn,
    afterLoadFailed: afterTopicsLoadFailed,
    afterCallFailed: afterTopicCallFailed,
  });
  const { run, showProblem } = inbox;
  const topics = inbox.items;

  const add = useCallback(
    async (text: string, isPrivate: boolean) => {
      const topic = topicFrom(text, isPrivate);
      if (!topic.ok) {
        showProblem(topic.error);
        return false;
      }
      return run(() => api.addTopic(sessionToken, topic.value), (added, current) =>
        withAdded(current, added),
      );
    },
    [api, run, sessionToken, showProblem],
  );

  const edit = useCallback(
    async (topic: TopicView, text: string, isPrivate: boolean) => {
      const changes = topicChangesFrom(topic, text, isPrivate);
      if (!changes.ok) {
        showProblem(changes.error);
        return false;
      }
      return run(async () => {
        if (changes.value.private === true) await clearSavedHousehold();
        return api.updateTopic(sessionToken, topic.id, changes.value);
      }, (edited, current) => withReplaced(current, edited));
    },
    [api, clearSavedHousehold, run, sessionToken, showProblem],
  );

  const remove = useCallback(
    (id: TopicId) =>
      run(async () => {
        await clearSavedHousehold();
        return api.removeTopic(sessionToken, id);
      }, (_, current) => withRemoved(current, id)),
    [api, clearSavedHousehold, run, sessionToken],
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
    busy: inbox.busy,
    load: inbox.load,
    add,
    edit,
    remove,
    move,
  };
};
