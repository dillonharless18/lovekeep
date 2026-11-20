import type { Result, TopicId, TopicInbox, TopicView } from "@kin/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDeps } from "../deps";
import { useSession } from "../session/SessionProvider";
import {
  afterTopicCallFailed,
  newTopicFrom,
  orderAfterMoving,
  withTopicAdded,
  withTopicEdited,
  withTopicRemoved,
  type ListTopicsError,
  type TopicCallError,
  type TopicProblem,
} from "./core";

export type TopicInboxState = {
  // Undefined until the inbox has loaded.
  readonly topics: readonly TopicView[] | undefined;
  // Loading the inbox couldn't reach Kin; `load` tries again.
  readonly loadFailed: boolean;
  readonly problem: TopicProblem | undefined;
  readonly busy: boolean;
  readonly load: () => Promise<void>;
  // Each answers whether it was done, so the screen can clear or close a field.
  readonly add: (text: string, isPrivate: boolean) => Promise<boolean>;
  readonly edit: (id: TopicId, text: string, isPrivate: boolean) => Promise<boolean>;
  readonly remove: (id: TopicId) => Promise<boolean>;
  readonly move: (id: TopicId, direction: "up" | "down") => Promise<boolean>;
};

// The shell around the Topics core: it calls the API, asks the core what
// follows a failure, and carries that out.
export const useTopicInbox = (): TopicInboxState => {
  const { api } = useDeps();
  const { state, recheck } = useSession();
  if (state.status !== "ready") throw new Error(`Topic Inbox used while ${state.status}`);
  const { sessionToken } = state;
  const [topics, setTopics] = useState<readonly TopicView[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [problem, setProblem] = useState<TopicProblem>();
  const [busy, setBusy] = useState(false);

  // The latest recheck, for the load that runs once per session: recheck
  // itself changes with every session state.
  const recheckRef = useRef(recheck);
  useEffect(() => {
    recheckRef.current = recheck;
  }, [recheck]);

  // Listing fails only for want of Kin, a session or a Household.
  const settleLoaded = useCallback(async (listed: Result<TopicInbox, ListTopicsError>) => {
    if (listed.ok) {
      setTopics(listed.value.topics);
      return;
    }
    if (afterTopicCallFailed(listed.error).kind === "check-session") await recheckRef.current();
    else setLoadFailed(true);
  }, []);

  useEffect(() => {
    api.listTopics(sessionToken).then(settleLoaded);
  }, [api, sessionToken, settleLoaded]);

  const load = useCallback(async () => {
    setLoadFailed(false);
    await settleLoaded(await api.listTopics(sessionToken));
  }, [api, sessionToken, settleLoaded]);

  // Runs one call, then applies its result to the inbox, or carries out what
  // follows its failure.
  const run = useCallback(
    async <T>(
      call: () => Promise<Result<T, TopicCallError>>,
      apply: (value: T, topics: readonly TopicView[]) => readonly TopicView[],
    ): Promise<boolean> => {
      setBusy(true);
      setProblem(undefined);
      try {
        const result = await call();
        if (result.ok) {
          setTopics((current) => apply(result.value, current ?? []));
          return true;
        }
        const decision = afterTopicCallFailed(result.error);
        switch (decision.kind) {
          case "stay":
            setProblem(decision.problem);
            break;
          case "reload":
            await load();
            break;
          case "check-session":
            await recheck();
            break;
        }
        return false;
      } finally {
        setBusy(false);
      }
    },
    [load, recheck],
  );

  const add = useCallback(
    async (text: string, isPrivate: boolean) => {
      const topic = newTopicFrom(text, isPrivate);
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

  // Sends both values; the API writes only what differs.
  const edit = useCallback(
    async (id: TopicId, text: string, isPrivate: boolean) => {
      const changes = newTopicFrom(text, isPrivate);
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
