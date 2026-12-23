import { useCallback } from "react";
import { useLoadedOnFocus } from "../loading/useLoadedOnFocus";
import {
  changesTheRow,
  pastMeetingsAfterCheck,
  pastMeetingsWithUpdated,
  type CheckAnswer,
  type PastMeetingsShown,
  type RecordedMeeting,
} from "../meetings/core";
import { useMeetingChecks } from "../meetings/useMeetingChecks";
import { useSession } from "../session/SessionProvider";
import { homeMeetingsAfterLoading, homeSections, homeSummaryAfterLoading, newestSummarized } from "./core";

export const useLastMeeting = () => {
  const { call } = useSession();
  const fetchMeetings = useCallback(() => call((api, token) => api.listPastMeetings(token)), [call]);
  const { shown, load, setShown } = useLoadedOnFocus(fetchMeetings, homeMeetingsAfterLoading);

  const summarizedId = newestSummarized(shown?.meetings)?.id;
  const fetchSummary = useCallback(
    async () => (summarizedId ? call((api, token) => api.getSummary(token, summarizedId)) : undefined),
    [call, summarizedId],
  );
  const { shown: summary } = useLoadedOnFocus(fetchSummary, homeSummaryAfterLoading);

  const updateShown = useCallback(
    (update: (current: PastMeetingsShown) => PastMeetingsShown) => setShown((current) => current && update(current)),
    [setShown],
  );
  const showChecked = useCallback(
    (checked: RecordedMeeting, answer: CheckAnswer) => {
      updateShown((current) => pastMeetingsAfterCheck(current, checked.id, answer));
      if (changesTheRow(checked, answer)) load();
    },
    [load, updateShown],
  );

  const { lastMeeting } = homeSections({ meetings: shown?.meetings, summary });
  const withoutSummary = lastMeeting?.withoutSummary;
  const { startChecksAgain } = useMeetingChecks(withoutSummary ? [withoutSummary] : [], showChecked);

  const showRetried = (retried: RecordedMeeting) => {
    updateShown((current) => pastMeetingsWithUpdated(current, retried));
    startChecksAgain();
    load();
  };

  return { lastMeeting, loadMeetings: load, showRetried };
};
