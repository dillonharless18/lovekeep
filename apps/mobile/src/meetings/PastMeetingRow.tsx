import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { ListRow } from "../ui/Rows";
import { Notice } from "../ui/Surfaces";
import {
  meetingStart,
  pastMeetingRowShown,
  retryOutcome,
  summaryOf,
  type RecordedMeeting,
  type RetryOutcome,
  type RetryRefused,
} from "./core";

export const PastMeetingRow = (props: {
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
  const { statusLineKey, summaryId, offersRetry, refusalKey } = pastMeetingRowShown(meeting, refused);
  const startedAt = meetingStart(meeting, timeZone, language);
  const row = { title: startedAt, ...(statusLineKey && { status: { text: t(statusLineKey) } }) };

  const clearRefusal = useCallback(() => setRefused(undefined), []);
  useFocusEffect(
    useCallback(() => {
      clearRefusal();
      return clearRefusal;
    }, [clearRefusal]),
  );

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
      {refusalKey && <Notice tone="error" message={t(refusalKey)} />}
    </>
  );
};
