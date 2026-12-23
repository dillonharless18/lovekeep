import type { Result } from "@kin/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "../session/SessionProvider";
import type { ListDecision } from "./core";

export type ListResource<T, Problem extends string, CallError extends string> = {
  readonly items: readonly T[] | undefined;
  readonly loadFailed: boolean;
  readonly problem: Problem | undefined;
  readonly problemAbout: string | undefined;
  readonly busy: boolean;
  readonly load: () => Promise<void>;
  readonly showProblem: (problem: Problem) => void;
  readonly clearProblem: () => void;
  readonly run: <V>(
    call: () => Promise<Result<V, CallError>>,
    apply: (value: V, items: readonly T[]) => readonly T[],
    about?: string,
  ) => Promise<boolean>;
};

export const useListResource = <
  T,
  Listed,
  Problem extends string,
  LoadError extends string,
  CallError extends string,
>(options: {
  readonly list: () => Promise<Result<Listed, LoadError>>;
  readonly itemsIn: (listed: Listed) => readonly T[];
  readonly afterLoadFailed: (error: LoadError) => ListDecision<Problem>;
  readonly afterCallFailed: (error: CallError) => ListDecision<Problem>;
}): ListResource<T, Problem, CallError> => {
  const { list } = options;
  const { recheck } = useSession();
  const [items, setItems] = useState<readonly T[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [problemAbout, setProblemAbout] = useState<string>();
  const [busy, setBusy] = useState(false);

  // Refs, since callers may pass new functions each render and the load runs once per session.
  const optionsRef = useRef(options);
  const carryOutRef = useRef<(decision: ListDecision<Problem>) => Promise<void>>(async () => {});

  const settleListed = useCallback(async (listed: Result<Listed, LoadError>) => {
    const { itemsIn, afterLoadFailed } = optionsRef.current;
    if (listed.ok) setItems(itemsIn(listed.value));
    else await carryOutRef.current(afterLoadFailed(listed.error));
  }, []);

  const relist = useCallback(async () => settleListed(await list()), [list, settleListed]);

  const carryOut = async (decision: ListDecision<Problem>) => {
    switch (decision.kind) {
      case "stay":
        setProblem(decision.problem);
        return;
      case "load-failed":
        setLoadFailed(true);
        return;
      case "reload":
        await relist();
        if (decision.problem) setProblem(decision.problem);
        return;
      case "check-session":
        await recheck();
        return;
    }
  };

  useEffect(() => {
    optionsRef.current = options;
    carryOutRef.current = carryOut;
  });

  useEffect(() => {
    list().then(settleListed);
  }, [list, settleListed]);

  const load = useCallback(async () => {
    setLoadFailed(false);
    await relist();
  }, [relist]);

  const run = useCallback(
    async <V>(
      call: () => Promise<Result<V, CallError>>,
      apply: (value: V, current: readonly T[]) => readonly T[],
      about?: string,
    ): Promise<boolean> => {
      setBusy(true);
      setProblem(undefined);
      setProblemAbout(about);
      try {
        const result = await call();
        if (result.ok) setItems((current) => apply(result.value, current ?? []));
        else await carryOutRef.current(optionsRef.current.afterCallFailed(result.error));
        return result.ok;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const showProblem = useCallback((shown: Problem) => {
    setProblem(shown);
    setProblemAbout(undefined);
  }, []);

  const clearProblem = useCallback(() => setProblem(undefined), []);

  return {
    items,
    loadFailed,
    problem,
    problemAbout: problem && problemAbout,
    busy,
    load,
    showProblem,
    clearProblem,
    run,
  };
};
