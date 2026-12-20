import type { MeetingId, MeetingView } from "@kin/shared";
import { router } from "expo-router";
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
  meetingDay,
  meetingStatusShown,
  opensSummary,
  pastMeetingsAfterLoading,
  pastMeetingsWithEarlier,
  type PastMeetingsShown,
} from "./core";

const openSummary = (meetingId: MeetingId) => router.push({ pathname: "/summary", params: { meeting: meetingId } });

const PastMeetingRow = ({ meeting }: { readonly meeting: MeetingView }) => {
  const { t } = useTranslation();
  const { timeZone, language } = useHousehold();
  const status = meetingStatusShown(meeting.status);
  const summarized = opensSummary(meeting);
  const row = {
    title: meetingDay(meeting, timeZone, language),
    status: { text: t(status.key), flagged: status.flagged },
  };
  return summarized ? <ListRow {...row} onPress={() => openSummary(summarized)} /> : <ListRow {...row} />;
};

export const PastMeetingsScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const fetchPastMeetings = useCallback(() => call((api, token) => api.listPastMeetings(token)), [call]);
  const { loaded, load, setLoaded, stillShowing } = useLoadedScreen(fetchPastMeetings, pastMeetingsAfterLoading);
  const [loadingEarlier, setLoadingEarlier] = useState(false);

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

  if (loaded.kind === "loading") return null;

  return (
    <Screen>
      <Heading>{t("meetings.title")}</Heading>
      {loaded.kind === "unreachable" ? (
        <UnreachableNotice onRetry={load} />
      ) : (
        <>
          {loaded.meetings.length === 0 && <Text tone="muted">{t("meetings.empty")}</Text>}
          {loaded.meetings.map((meeting) => (
            <PastMeetingRow key={meeting.id} meeting={meeting} />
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
