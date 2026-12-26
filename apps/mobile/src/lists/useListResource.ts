import type { Result } from "@lovekeep/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "../session/SessionProvider";
import {
  afterRefreshFailed,
  failureAfterClosing,
  failureAfterTopCleared,
  itemAskedAbout,
  problemShown,
  type FailureAbout,
  type ListDecision,
  type Listed,
  type ListFailure,
} from "./core";
import { makeOneAtATime, makeOneWaiting } from "./oneAtATime";

export type ListQuestionState<Id extends string, Problem extends string> = {
  readonly about: Id | undefined;
  readonly problem: Problem | undefined;
  readonly ask: (about: Id) => void;
  readonly keep: () => void;
};

export type ListResource<T extends Listed, Problem extends string, CallError extends string> = {
  readonly items: readonly T[] | undefined;
  readonly loadFailed: boolean;
  readonly problem: Problem | undefined;
  readonly addingProblem: Problem | undefined;
  readonly question: ListQuestionState<T["id"], Problem>;
  readonly busy: boolean;
  readonly load: () => Promise<void>;
  readonly refresh: () => Promise<void>;
  readonly showProblem: (problem: Problem, about?: FailureAbout<T["id"]>) => void;
  readonly clearProblem: () => void;
  readonly run: <V>(
    call: () => Promise<Result<V, CallError>>,
    apply: (value: V, items: readonly T[]) => readonly T[],
    about?: FailureAbout<T["id"]>,
  ) => Promise<boolean>;
};

export const useListResource = <
  T extends Listed,
  ListAnswer,
  Problem extends string,
  LoadError extends string,
  CallError extends string,
>(options: {
  readonly list: () => Promise<Result<ListAnswer, LoadError>>;
  readonly itemsIn: (listed: ListAnswer) => readonly T[];
  readonly afterLoadFailed: (error: LoadError) => ListDecision<Problem>;
  readonly afterCallFailed: (error: CallError) => ListDecision<Problem>;
}): ListResource<T, Problem, CallError> => {
  const { list } = options;
  const { recheck } = useSession();
  const [items, setItems] = useState<readonly T[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [failure, setFailure] = useState<ListFailure<Problem, T["id"]>>();
  const [asked, setAsked] = useState<T["id"]>();
  const [runsInFlight, setRunsInFlight] = useState(0);
  const [inTurn] = useState(makeOneAtATime);
  const [oneWaiting] = useState(() => makeOneWaiting(inTurn));

  // Refs, so load, refresh and run stay the same across renders: effects depend
  // on them, and would load again each time a caller passed a new function.
  const optionsRef = useRef(options);
  const itemsRef = useRef(items);
  const carryOutRef = useRef<(decision: ListDecision<Problem>, about?: FailureAbout<T["id"]>) => Promise<void>>(async () => {});

  const showListed = useCallback((listed: ListAnswer) => {
    setItems(optionsRef.current.itemsIn(listed));
    setLoadFailed(false);
  }, []);

  const relist = useCallback(async () => {
    const listed = await list();
    if (listed.ok) showListed(listed.value);
    else await carryOutRef.current(optionsRef.current.afterLoadFailed(listed.error));
  }, [list, showListed]);

  const carryOut = async (decision: ListDecision<Problem>, about?: FailureAbout<T["id"]>) => {
    switch (decision.kind) {
      case "stay":
        setFailure({ problem: decision.problem, about });
        return;
      case "load-failed":
        setLoadFailed(true);
        return;
      case "reload":
        await relist();
        if (decision.problem) setFailure({ problem: decision.problem, about });
        return;
      case "check-session": {
        const checked = await recheck();
        if (!checked.ok) setLoadFailed(true);
        return;
      }
    }
  };

  useEffect(() => {
    optionsRef.current = options;
    itemsRef.current = items;
    carryOutRef.current = carryOut;
  });

  useEffect(() => {
    inTurn(relist);
  }, [inTurn, relist]);

  const load = useCallback(async () => {
    setLoadFailed(false);
    await inTurn(relist);
  }, [inTurn, relist]);

  const refresh = useCallback(
    () =>
      oneWaiting(async () => {
        const listed = await list();
        if (listed.ok) return showListed(listed.value);
        const next = afterRefreshFailed(optionsRef.current.afterLoadFailed(listed.error), itemsRef.current);
        if (next.kind !== "keep-items") await carryOutRef.current(next);
      }),
    [list, oneWaiting, showListed],
  );

  const run = useCallback(
    async <V>(
      call: () => Promise<Result<V, CallError>>,
      apply: (value: V, current: readonly T[]) => readonly T[],
      about?: FailureAbout<T["id"]>,
    ): Promise<boolean> => {
      setRunsInFlight((count) => count + 1);
      setFailure(undefined);
      try {
        return await inTurn(async () => {
          const result = await call();
          if (result.ok) setItems((current) => apply(result.value, current ?? []));
          else await carryOutRef.current(optionsRef.current.afterCallFailed(result.error), about);
          return result.ok;
        });
      } finally {
        setRunsInFlight((count) => count - 1);
      }
    },
    [inTurn],
  );

  const showProblem = useCallback(
    (problem: Problem, about?: FailureAbout<T["id"]>) => setFailure({ problem, about }),
    [],
  );

  const about = itemAskedAbout(items, asked);

  const clearProblem = useCallback(() => setFailure((current) => failureAfterTopCleared(current, about)), [about]);

  const { atTheTop, besideTheQuestion, whereAdding } = problemShown(failure, about);
  const closeAndAsk = (next: T["id"] | undefined) => {
    setFailure((current) => failureAfterClosing(current, about));
    setAsked(next);
  };

  return {
    items,
    loadFailed,
    problem: atTheTop,
    addingProblem: whereAdding,
    question: { about, problem: besideTheQuestion, ask: closeAndAsk, keep: () => closeAndAsk(undefined) },
    busy: runsInFlight > 0,
    load,
    refresh,
    showProblem,
    clearProblem,
    run,
  };
};
