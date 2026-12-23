import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { useActionItems } from "../action-items/useActionItems";
import { useLoadedOnFocus } from "../loading/useLoadedOnFocus";
import {
  changesTheRow,
  finishedASummary,
  pastMeetingsAfterCheck,
  pastMeetingsWithUpdated,
  type CheckAnswer,
  type PastMeetingsShown,
  type RecordedMeeting,
} from "../meetings/core";
import { useMeetingChecks } from "../meetings/useMeetingChecks";
import { useSession } from "../session/SessionProvider";
import { homeMeetingsAfterLoading, homeSections, homeSummaryAfterLoading, newestSummarized } from "./core";

const useActionItemsOnHome = () => {
  const { items, today, problem, busy, load, clearProblem, setDone } = useActionItems();
  const loadsOnMount = useRef(true);

  useFocusEffect(
    useCallback(() => {
      if (loadsOnMount.current) loadsOnMount.current = false;
      else load();
      return clearProblem;
    }, [clearProblem, load]),
  );

  return { items, today, problem, busy, load, setDone };
};

export const useHomeSections = () => {
  const { call } = useSession();
  const { items, load: loadActionItems, ...actionItemControls } = useActionItemsOnHome();
  const fetchMeetings = useCallback(() => call((api, token) => api.listPastMeetings(token)), [call]);
  const { shown, load, setShown } = useLoadedOnFocus(fetchMeetings, homeMeetingsAfterLoading);

  const summarizedId = newestSummarized(shown?.meetings)?.id;
  const fetchSummary = useCallback(
    async () => (summarizedId ? call((api, token) => api.getSummary(token, summarizedId)) : undefined),
    [call, summarizedId],
  );
  const { shown: summary, load: loadSummary } = useLoadedOnFocus(fetchSummary, homeSummaryAfterLoading);

  const updateShown = useCallback(
    (update: (current: PastMeetingsShown) => PastMeetingsShown) => setShown((current) => current && update(current)),
    [setShown],
  );
  const showChecked = useCallback(
    (checked: RecordedMeeting, answer: CheckAnswer) => {
      updateShown((current) => pastMeetingsAfterCheck(current, checked.id, answer));
      if (changesTheRow(checked, answer)) load();
      if (finishedASummary(answer)) loadActionItems();
    },
    [load, loadActionItems, updateShown],
  );

  const { lastMeeting, actionItems } = homeSections({ meetings: shown?.meetings, summary, actionItems: items });
  const withoutSummary = lastMeeting?.withoutSummary;
  const { startChecksAgain } = useMeetingChecks(withoutSummary ? [withoutSummary] : [], showChecked);

  const showRetried = (retried: RecordedMeeting) => {
    updateShown((current) => pastMeetingsWithUpdated(current, retried));
    startChecksAgain();
    load();
  };

  const reload = () => {
    load();
    loadSummary();
    loadActionItems();
  };

  return { lastMeeting, actionItems, actionItemControls, reload, showRetried };
};
