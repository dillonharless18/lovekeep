import {
  todayFor,
  type ImportantDateId,
  type ImportantDateList,
  type ImportantDateView,
  type LocalDate,
} from "@lovekeep/shared";
import { useCallback } from "react";
import { useDeps } from "../deps";
import { goneCountsAsRemoved, withAdded, withRemoved, withReplaced } from "../lists/core";
import { useListResource, type ListQuestionState } from "../lists/useListResource";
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
  type ListImportantDatesError,
} from "./core";

export type ImportantDatesState = {
  readonly importantDates: readonly DatedImportantDate[] | undefined;
  readonly today: LocalDate;
  readonly loadFailed: boolean;
  readonly problem: ImportantDateProblem | undefined;
  readonly question: ListQuestionState<ImportantDateId, ImportantDateProblem>;
  readonly busy: boolean;
  readonly load: () => Promise<void>;
  readonly clearProblem: () => void;
  readonly add: (form: ImportantDateForm) => Promise<boolean>;
  readonly edit: (id: ImportantDateId, form: ImportantDateForm) => Promise<boolean>;
  readonly remove: (id: ImportantDateId) => Promise<boolean>;
};

const importantDatesIn = (listed: ImportantDateList) => listed.importantDates;

export const useImportantDates = (): ImportantDatesState => {
  const { api, clock } = useDeps();
  const { state } = useSession();
  if (state.status !== "ready") throw new Error(`ImportantDates used while ${state.status}`);
  const { sessionToken, household } = state;

  const list = useCallback(() => api.listImportantDates(sessionToken), [api, sessionToken]);
  const dates = useListResource<
    ImportantDateView,
    ImportantDateList,
    ImportantDateProblem,
    ListImportantDatesError,
    ImportantDateCallError
  >({
    list,
    itemsIn: importantDatesIn,
    afterLoadFailed: afterImportantDatesLoadFailed,
    afterCallFailed: afterImportantDateCallFailed,
  });
  const { run, showProblem } = dates;

  const add = useCallback(
    async (form: ImportantDateForm) => {
      const importantDate = importantDateFrom(form);
      if (!importantDate.ok) {
        showProblem(importantDate.error);
        return false;
      }
      return run(() => api.addImportantDate(sessionToken, importantDate.value), (added, current) =>
        withAdded(current, added),
      );
    },
    [api, run, sessionToken, showProblem],
  );

  const edit = useCallback(
    async (id: ImportantDateId, form: ImportantDateForm) => {
      const replacement = importantDateFrom(form);
      if (!replacement.ok) {
        showProblem(replacement.error);
        return false;
      }
      return run(
        () => api.updateImportantDate(sessionToken, id, replacement.value),
        (edited, current) => withReplaced(current, edited),
      );
    },
    [api, run, sessionToken, showProblem],
  );

  const remove = useCallback(
    (id: ImportantDateId) =>
      run(
        async () => goneCountsAsRemoved(await api.removeImportantDate(sessionToken, id), "important-date-not-found"),
        (_, current) => withRemoved(current, id),
        { kind: "item", id },
      ),
    [api, run, sessionToken],
  );

  const today = todayFor(household, clock.now());
  return {
    importantDates: dates.items && inCalendarOrder(dates.items, today),
    today,
    loadFailed: dates.loadFailed,
    problem: dates.problem,
    question: dates.question,
    busy: dates.busy,
    load: dates.load,
    clearProblem: dates.clearProblem,
    add,
    edit,
    remove,
  };
};
