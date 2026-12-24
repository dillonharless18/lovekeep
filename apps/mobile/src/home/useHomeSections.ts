import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { useActionItems } from "../action-items/useActionItems";
import { useLoadedOnFocus } from "../loading/useLoadedOnFocus";
import { useRefreshOnReturn } from "../loading/useRefreshOnReturn";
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
  const { items, today, problem, busy, load, refresh, clearProblem, setDone } = useActionItems();
  useRefreshOnReturn(refresh, "already-loaded");
  useFocusEffect(useCallback(() => clearProblem, [clearProblem]));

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
