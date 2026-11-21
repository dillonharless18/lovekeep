import type { Result, TopicId, TopicInbox, TopicView } from "@kin/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDeps } from "../deps";
import { useSession } from "../session/SessionProvider";
import {
  afterTopicCallFailed,
  afterTopicsLoadFailed,
  orderAfterMoving,
  topicFrom,
  withTopicAdded,
  withTopicEdited,
  withTopicRemoved,
  type ListTopicsError,
  type TopicCallError,
  type TopicProblem,
  type TopicsDecision,
} from "./core";

export type TopicInboxState = {
  readonly topics: readonly TopicView[] | undefined;
  readonly loadFailed: boolean;
  readonly problem: TopicProblem | undefined;
  readonly busy: boolean;
  readonly load: () => Promise<void>;
  readonly add: (text: string, isPrivate: boolean) => Promise<boolean>;
  readonly edit: (id: TopicId, text: string, isPrivate: boolean) => Promise<boolean>;
  readonly remove: (id: TopicId) => Promise<boolean>;
  readonly move: (id: TopicId, direction: "up" | "down") => Promise<boolean>;
};

export const useTopicInbox = (): TopicInboxState => {
  const { api } = useDeps();
  const { state, recheck } = useSession();
  if (state.status !== "ready") throw new Error(`Topic Inbox used while ${state.status}`);
  const { sessionToken } = state;
  const [topics, setTopics] = useState<readonly TopicView[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [problem, setProblem] = useState<TopicProblem>();
  const [busy, setBusy] = useState(false);

  // A ref, since carryOut changes with every session state and the load runs once per session.
  const carryOutRef = useRef<(decision: TopicsDecision) => Promise<void>>(async () => {});

  const settleListed = useCallback(async (listed: Result<TopicInbox, ListTopicsError>) => {
    if (listed.ok) setTopics(listed.value.topics);
    else await carryOutRef.current(afterTopicsLoadFailed(listed.error));
  }, []);

  const listInbox = useCallback(
    async () => settleListed(await api.listTopics(sessionToken)),
    [api, sessionToken, settleListed],
  );

  const carryOut = async (decision: TopicsDecision) => {
    switch (decision.kind) {
      case "stay":
        setProblem(decision.problem);
        return;
      case "load-failed":
        setLoadFailed(true);
        return;
      case "reload":
        await listInbox();
        return;
      case "check-session":
        await recheck();
        return;
    }
  };

  useEffect(() => {
    carryOutRef.current = carryOut;
  });

  useEffect(() => {
    api.listTopics(sessionToken).then(settleListed);
  }, [api, sessionToken, settleListed]);

  const load = useCallback(async () => {
    setLoadFailed(false);
    await listInbox();
  }, [listInbox]);

  const run = useCallback(
    async <T>(
      call: () => Promise<Result<T, TopicCallError>>,
      apply: (value: T, topics: readonly TopicView[]) => readonly TopicView[],
    ): Promise<boolean> => {
      setBusy(true);
      setProblem(undefined);
      try {
        const result = await call();
        if (result.ok) setTopics((current) => apply(result.value, current ?? []));
        else await carryOutRef.current(afterTopicCallFailed(result.error));
        return result.ok;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const add = useCallback(
    async (text: string, isPrivate: boolean) => {
      const topic = topicFrom(text, isPrivate);
      if (!topic.ok) {
        setProblem(topic.error);
        return false;
      }
      return run(() => api.addTopic(sessionToken, topic.value), (added, current) =>
        withTopicAdded(current, added),
      );
    },
    [api, run, sessionToken],
  );

  const edit = useCallback(
    async (id: TopicId, text: string, isPrivate: boolean) => {
      const changes = topicFrom(text, isPrivate);
      if (!changes.ok) {
        setProblem(changes.error);
        return false;
      }
      return run(() => api.updateTopic(sessionToken, id, changes.value), (edited, current) =>
        withTopicEdited(current, edited),
      );
    },
    [api, run, sessionToken],
  );

  const remove = useCallback(
    (id: TopicId) =>
      run(() => api.removeTopic(sessionToken, id), (_, current) => withTopicRemoved(current, id)),
    [api, run, sessionToken],
  );

  const move = useCallback(
    async (id: TopicId, direction: "up" | "down") => {
      const order = orderAfterMoving(topics ?? [], id, direction);
      if (!order) return false;
      return run(() => api.reorderTopics(sessionToken, order), (inbox) => inbox.topics);
    },
    [api, run, sessionToken, topics],
  );

  return { topics, loadFailed, problem, busy, load, add, edit, remove, move };
};
