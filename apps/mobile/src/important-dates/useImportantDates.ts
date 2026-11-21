import {
  localDateOf,
  type ImportantDateId,
  type ImportantDateList,
  type ImportantDateView,
  type Result,
} from "@kin/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDeps } from "../deps";
import { useSession } from "../session/SessionProvider";
import {
  afterImportantDateCallFailed,
  afterImportantDatesLoadFailed,
  importantDateFrom,
  inCalendarOrder,
  type DatedImportantDate,
  type ImportantDateCallError,
  type ImportantDateForm,
  type ImportantDateProblem,
  type ImportantDatesDecision,
  type ListImportantDatesError,
} from "./core";

export type ImportantDatesState = {
  readonly importantDates: readonly DatedImportantDate[] | undefined;
  readonly loadFailed: boolean;
  readonly problem: ImportantDateProblem | undefined;
  readonly busy: boolean;
  readonly load: () => Promise<void>;
  readonly add: (form: ImportantDateForm) => Promise<boolean>;
  readonly edit: (id: ImportantDateId, form: ImportantDateForm) => Promise<boolean>;
  readonly remove: (id: ImportantDateId) => Promise<boolean>;
};

export const useImportantDates = (): ImportantDatesState => {
  const { api, deviceTimeZone } = useDeps();
  const { state, recheck } = useSession();
  if (state.status !== "ready") throw new Error(`ImportantDates used while ${state.status}`);
  const { sessionToken } = state;
  const [importantDates, setImportantDates] = useState<readonly ImportantDateView[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [problem, setProblem] = useState<ImportantDateProblem>();
  const [busy, setBusy] = useState(false);

  // A ref, since carryOut changes with every session state and the load runs once per session.
  const carryOutRef = useRef<(decision: ImportantDatesDecision) => Promise<void>>(async () => {});

  const settleListed = useCallback(
    async (listed: Result<ImportantDateList, ListImportantDatesError>) => {
      if (listed.ok) setImportantDates(listed.value.importantDates);
      else await carryOutRef.current(afterImportantDatesLoadFailed(listed.error));
    },
    [],
  );

  const list = useCallback(
    async () => settleListed(await api.listImportantDates(sessionToken)),
    [api, sessionToken, settleListed],
  );

  const carryOut = async (decision: ImportantDatesDecision) => {
    switch (decision.kind) {
      case "stay":
        setProblem(decision.problem);
        return;
      case "load-failed":
        setLoadFailed(true);
        return;
      case "reload":
        await list();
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
    api.listImportantDates(sessionToken).then(settleListed);
  }, [api, sessionToken, settleListed]);

  const load = useCallback(async () => {
    setLoadFailed(false);
    await list();
  }, [list]);

  const run = useCallback(
    async <T>(
      call: () => Promise<Result<T, ImportantDateCallError>>,
      apply: (value: T, current: readonly ImportantDateView[]) => readonly ImportantDateView[],
    ): Promise<boolean> => {
      setBusy(true);
      setProblem(undefined);
      try {
        const result = await call();
        if (result.ok) setImportantDates((current) => apply(result.value, current ?? []));
        else await carryOutRef.current(afterImportantDateCallFailed(result.error));
        return result.ok;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const add = useCallback(
    async (form: ImportantDateForm) => {
      const importantDate = importantDateFrom(form);
      if (!importantDate.ok) {
        setProblem(importantDate.error);
        return false;
      }
      return run(
        () => api.addImportantDate(sessionToken, importantDate.value),
        (added, current) => [...current, added],
      );
    },
    [api, run, sessionToken],
  );

  const edit = useCallback(
    async (id: ImportantDateId, form: ImportantDateForm) => {
      const replacement = importantDateFrom(form);
      if (!replacement.ok) {
        setProblem(replacement.error);
        return false;
      }
      return run(
        () => api.updateImportantDate(sessionToken, id, replacement.value),
        (edited, current) => current.map((each) => (each.id === id ? edited : each)),
      );
    },
    [api, run, sessionToken],
  );

  const remove = useCallback(
    (id: ImportantDateId) =>
      run(
        () => api.removeImportantDate(sessionToken, id),
        (_, current) => current.filter((each) => each.id !== id),
      ),
    [api, run, sessionToken],
  );

  const today = localDateOf(new Date(), deviceTimeZone());
  return {
    importantDates: importantDates && inCalendarOrder(importantDates, today),
    loadFailed,
    problem,
    busy,
    load,
    add,
    edit,
    remove,
  };
};
