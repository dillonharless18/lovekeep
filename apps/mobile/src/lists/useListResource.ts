import type { Result } from "@kin/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "../session/SessionProvider";
import type { ListDecision } from "./core";

export type ListResource<T, Problem extends string, CallError extends string> = {
  readonly items: readonly T[] | undefined;
  readonly loadFailed: boolean;
  readonly problem: Problem | undefined;
  readonly busy: boolean;
  readonly load: () => Promise<void>;
  readonly showProblem: (problem: Problem) => void;
  readonly run: <V>(
    call: () => Promise<Result<V, CallError>>,
    apply: (value: V, items: readonly T[]) => readonly T[],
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
  const { list, itemsIn, afterLoadFailed, afterCallFailed } = options;
  const { recheck } = useSession();
  const [items, setItems] = useState<readonly T[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);

  // A ref, since carryOut changes with every session state and the load runs once per session.
  const carryOutRef = useRef<(decision: ListDecision<Problem>) => Promise<void>>(async () => {});

  const settleListed = useCallback(
    async (listed: Result<Listed, LoadError>) => {
      if (listed.ok) setItems(itemsIn(listed.value));
      else await carryOutRef.current(afterLoadFailed(listed.error));
    },
    [itemsIn, afterLoadFailed],
  );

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
    ): Promise<boolean> => {
      setBusy(true);
      setProblem(undefined);
      try {
        const result = await call();
        if (result.ok) setItems((current) => apply(result.value, current ?? []));
        else await carryOutRef.current(afterCallFailed(result.error));
        return result.ok;
      } finally {
        setBusy(false);
      }
    },
    [afterCallFailed],
  );

  return { items, loadFailed, problem, busy, load, showProblem: setProblem, run };
};
