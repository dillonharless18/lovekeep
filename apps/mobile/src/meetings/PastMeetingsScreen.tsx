import type { MeetingView } from "@kin/shared";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useLoadedScreen } from "../loading/useLoadedScreen";
import { useHousehold, useSession } from "../session/SessionProvider";
import { ListRow } from "../ui/Rows";
import { Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { meetingDay, meetingStatusShown, pastMeetingsAfterLoading } from "./core";

const PastMeetingRow = ({ meeting }: { readonly meeting: MeetingView }) => {
  const { t } = useTranslation();
  const { timeZone, language } = useHousehold();
  const status = meetingStatusShown(meeting.status);
  return (
    <ListRow
      title={meetingDay(meeting, timeZone, language)}
      status={{ text: t(status.key), flagged: status.flagged }}
    />
  );
};

export const PastMeetingsScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const fetchPastMeetings = useCallback(() => call((api, token) => api.listPastMeetings(token)), [call]);
  const { loaded, load } = useLoadedScreen(fetchPastMeetings, pastMeetingsAfterLoading);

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
        </>
      )}
    </Screen>
  );
};
