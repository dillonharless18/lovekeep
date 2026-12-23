import type { MeetingId } from "@kin/shared";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLoadedScreen } from "../loading/useLoadedScreen";
import { useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import {
  pastMeetingsAfterCheck,
  pastMeetingsAfterLoading,
  pastMeetingsWithEarlier,
  pastMeetingsWithUpdated,
  type CheckAnswer,
  type PastMeetingsShown,
  type RecordedMeeting,
} from "./core";
import { PastMeetingRow } from "./PastMeetingRow";
import { useMeetingChecks } from "./useMeetingChecks";

export const PastMeetingsScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const fetchPastMeetings = useCallback(() => call((api, token) => api.listPastMeetings(token)), [call]);
  const { loaded, load, setLoaded, stillShowing } = useLoadedScreen(fetchPastMeetings, pastMeetingsAfterLoading);
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  const updateShown = useCallback(
    (update: (shown: PastMeetingsShown) => PastMeetingsShown) =>
      setLoaded((current) => (current.kind === "loaded" ? update(current) : current)),
    [setLoaded],
  );

  const showChecked = useCallback(
    (checked: MeetingId, answer: CheckAnswer) => updateShown((shown) => pastMeetingsAfterCheck(shown, checked, answer)),
    [updateShown],
  );
  const { startChecksAgain } = useMeetingChecks(loaded.kind === "loaded" ? loaded.meetings : [], showChecked);

  const showRetried = (retried: RecordedMeeting) => {
    updateShown((shown) => pastMeetingsWithUpdated(shown, retried));
    startChecksAgain();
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
