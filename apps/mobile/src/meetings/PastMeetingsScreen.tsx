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
  meetingStart,
  meetingToCheck,
  recordedMeetingShown,
  summaryOf,
  pastMeetingsAfterCheck,
  pastMeetingsAfterLoading,
  pastMeetingsWithEarlier,
  pastMeetingsWithUpdated,
  retryOutcome,
  type PastMeetingsShown,
  type RecordedMeeting,
  type RetryOutcome,
} from "./core";

const MEETING_CHECK_MILLISECONDS = 3000;

type RetryRefusalKey = Extract<RetryOutcome, { readonly kind: "refused" | "ended" }>["key"];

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
  const [refusal, setRefusal] = useState<RetryRefusalKey>();
  const [offerEnded, setOfferEnded] = useState(false);
  const { rowKey, summaryId, offersRetry } = recordedMeetingShown(meeting);
  const startedAt = meetingStart(meeting, timeZone, language);
  const row = { title: startedAt, status: { text: t(rowKey) } };

  const followRetryOutcome = (outcome: RetryOutcome) => {
    switch (outcome.kind) {
      case "retried":
        return props.onRetried(outcome.meeting);
      case "refused":
        return setRefusal(outcome.key);
      case "ended":
        setRefusal(outcome.key);
        return setOfferEnded(true);
      case "reload":
        return props.onMovedOn();
    }
  };

  const tryAgain = async () => {
    setRetrying(true);
    setRefusal(undefined);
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
      {offersRetry && !offerEnded && (
        <Button variant="secondary" label={t("common.retry")} context={startedAt} disabled={retrying} onPress={tryAgain} />
      )}
      {refusal && <Notice tone="error" message={t(refusal)} />}
    </>
  );
};

export const PastMeetingsScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const fetchPastMeetings = useCallback(() => call((api, token) => api.listPastMeetings(token)), [call]);
  const { loaded, load, setLoaded, stillShowing } = useLoadedScreen(fetchPastMeetings, pastMeetingsAfterLoading);
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  const [checksMade, setChecksMade] = useState(0);
  const checkNext = loaded.kind === "loaded" ? meetingToCheck(loaded.meetings, checksMade) : undefined;

  useFocusEffect(
    useCallback(() => {
      if (!checkNext) return;
      let stillWanted = true;
      const waiting = setTimeout(async () => {
        const answer = await call((api, token) => api.getMeeting(token, checkNext));
        if (!stillWanted) return;
        setLoaded((current) => (current.kind === "loaded" ? pastMeetingsAfterCheck(current, answer) : current));
        setChecksMade(checksMade + 1);
      }, MEETING_CHECK_MILLISECONDS);
      return () => {
        stillWanted = false;
        clearTimeout(waiting);
      };
    }, [call, checkNext, checksMade, setLoaded]),
  );

  const showEarlier = async (shown: PastMeetingsShown) => {
    const before = shown.nextBefore;
    if (before === null) return;
    const current = stillShowing();
    setLoadingEarlier(true);
    try {
      const answer = await call((api, token) => api.listPastMeetings(token, before));
      if (!current()) return;
      const after = pastMeetingsWithEarlier(shown, answer);
      if (after) setLoaded(after);
    } finally {
      setLoadingEarlier(false);
    }
  };

  if (loaded.kind === "loading") return <Screen />;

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
              onRetried={(retried) =>
                setLoaded((current) => (current.kind === "loaded" ? pastMeetingsWithUpdated(current, retried) : current))
              }
              onMovedOn={load}
            />
          ))}
          {loaded.earlierUnreachable && <Notice tone="error" message={t("common.unreachable")} />}
          {loaded.nextBefore !== null && (
            <Button
              variant="secondary"
              label={t("meetings.showEarlier")}
              disabled={loadingEarlier}
              onPress={() => showEarlier(loaded)}
            />
          )}
        </>
      )}
    </Screen>
  );
};
