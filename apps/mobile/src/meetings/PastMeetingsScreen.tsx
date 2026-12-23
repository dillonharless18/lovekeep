import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLoadedScreen } from "../loading/useLoadedScreen";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { ListRow } from "../ui/Rows";
import { Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import {
  checksAfter,
  checksStartedAgain,
  checkWaitMs,
  meetingStart,
  meetingToCheck,
  NO_CHECKS_YET,
  pastMeetingRowShown,
  summaryOf,
  pastMeetingsAfterCheck,
  pastMeetingsAfterLoading,
  pastMeetingsWithEarlier,
  pastMeetingsWithUpdated,
  retryOutcome,
  type PastMeetingsShown,
  type RecordedMeeting,
  type RetryOutcome,
  type RetryRefused,
} from "./core";

const PastMeetingRow = (props: {
  readonly meeting: RecordedMeeting;
  readonly onRetried: (meeting: RecordedMeeting) => void;
  readonly onMovedOn: () => void;
}) => {
  const { meeting } = props;
  const { t } = useTranslation();
  const { call } = useSession();
  const { timeZone, language } = useHousehold();
  const [retrying, setRetrying] = useState(false);
  const [refused, setRefused] = useState<RetryRefused>();
  const { statusLineKey, summaryId, offersRetry } = pastMeetingRowShown(meeting, refused);
  const startedAt = meetingStart(meeting, timeZone, language);
  const row = { title: startedAt, ...(statusLineKey && { status: { text: t(statusLineKey) } }) };

  const followRetryOutcome = (outcome: RetryOutcome) => {
    switch (outcome.kind) {
      case "retried":
        return props.onRetried(outcome.meeting);
      case "refused":
      case "ended":
        return setRefused(outcome);
      case "reload":
        return props.onMovedOn();
    }
  };

  const tryAgain = async () => {
    setRetrying(true);
    setRefused(undefined);
    try {
      const outcome = retryOutcome(await call((api, token) => api.retryProcessing(token, meeting.id)));
      if (outcome) followRetryOutcome(outcome);
    } finally {
      setRetrying(false);
    }
  };

  return (
    <>
      {summaryId ? <ListRow {...row} onPress={() => router.push(summaryOf(summaryId))} /> : <ListRow {...row} />}
      {offersRetry && (
        <Button variant="secondary" label={t("common.retry")} context={startedAt} disabled={retrying} onPress={tryAgain} />
      )}
      {refused && <Notice tone="error" message={t(refused.key)} />}
    </>
  );
};

export const PastMeetingsScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const fetchPastMeetings = useCallback(() => call((api, token) => api.listPastMeetings(token)), [call]);
  const { loaded, load, setLoaded, stillShowing } = useLoadedScreen(fetchPastMeetings, pastMeetingsAfterLoading);
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  const [checks, setChecks] = useState(NO_CHECKS_YET);
  const checkNext = loaded.kind === "loaded" ? meetingToCheck(loaded.meetings, checks) : undefined;

  const updateShown = useCallback(
    (update: (shown: PastMeetingsShown) => PastMeetingsShown) =>
      setLoaded((current) => (current.kind === "loaded" ? update(current) : current)),
    [setLoaded],
  );

  useFocusEffect(useCallback(() => setChecks(checksStartedAgain), []));

  useFocusEffect(
    useCallback(() => {
      if (!checkNext) return;
      let stillWanted = true;
      const waiting = setTimeout(async () => {
        const answer = await call((api, token) => api.getMeeting(token, checkNext.id));
        if (!stillWanted) return;
        updateShown((shown) => pastMeetingsAfterCheck(shown, checkNext.id, answer));
        setChecks(checksAfter(checks, checkNext, answer));
      }, checkWaitMs(checks));
      return () => {
        stillWanted = false;
        clearTimeout(waiting);
      };
    }, [call, checkNext, checks, updateShown]),
  );

  const showRetried = (retried: RecordedMeeting) => {
    updateShown((shown) => pastMeetingsWithUpdated(shown, retried));
    setChecks(checksStartedAgain);
  };

  const showEarlier = async (before: string) => {
    const current = stillShowing();
    setLoadingEarlier(true);
    try {
      const answer = await call((api, token) => api.listPastMeetings(token, before));
      if (!current()) return;
      updateShown((shown) => pastMeetingsWithEarlier(shown, before, answer));
    } finally {
      setLoadingEarlier(false);
    }
  };

  if (loaded.kind === "loading") return <Screen />;
  const earlierThan = loaded.kind === "loaded" ? loaded.nextBefore : null;

  return (
    <Screen>
      <Heading>{t("meetings.title")}</Heading>
      {loaded.kind === "unreachable" ? (
        <UnreachableNotice onRetry={load} />
      ) : (
        <>
          {loaded.meetings.length === 0 && <Text tone="muted">{t("meetings.empty")}</Text>}
          {loaded.meetings.map((meeting) => (
            <PastMeetingRow
              key={meeting.id}
              meeting={meeting}
              onRetried={showRetried}
              onMovedOn={load}
            />
          ))}
          {loaded.earlierUnreachable && <Notice tone="error" message={t("common.unreachable")} />}
          {earlierThan !== null && (
            <Button
              variant="secondary"
              label={t("meetings.showEarlier")}
              disabled={loadingEarlier}
              onPress={() => showEarlier(earlierThan)}
            />
          )}
        </>
      )}
    </Screen>
  );
};
