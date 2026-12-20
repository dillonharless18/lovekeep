import { MeetingId, type Transcript } from "@kin/shared";
import { useLocalSearchParams } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useLoadedScreen } from "../loading/useLoadedScreen";
import { useSession } from "../session/SessionProvider";
import { Stack } from "../ui/Rows";
import { Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { readingAfterLoading } from "./core";

const TranscriptSegments = ({ transcript }: { readonly transcript: Transcript }) => {
  const { t } = useTranslation();
  if (transcript.segments.length === 0) return <Text tone="muted">{t("transcript.empty")}</Text>;
  return transcript.segments.map(({ speaker, text }, position) => (
    <Stack key={position} gap="sm">
      <Text variant="label">{speaker}</Text>
      <Text>{text}</Text>
    </Stack>
  ));
};

const transcriptAfterLoading = readingAfterLoading<Transcript>;

const LoadedTranscript = ({ meetingId }: { readonly meetingId: MeetingId }) => {
  const { t } = useTranslation();
  const { call } = useSession();
  const fetchTranscript = useCallback(
    () => call((api, token) => api.getTranscript(token, meetingId)),
    [call, meetingId],
  );
  const { loaded, load } = useLoadedScreen(fetchTranscript, transcriptAfterLoading);

  if (loaded.kind === "loading") return null;
  return (
    <Screen>
      <Heading>{t("transcript.title")}</Heading>
      {loaded.kind === "unreachable" && <UnreachableNotice onRetry={load} />}
      {loaded.kind === "unavailable" && <Notice message={t("transcript.unavailable")} />}
      {loaded.kind === "loaded" && <TranscriptSegments transcript={loaded.value} />}
    </Screen>
  );
};

export const TranscriptScreen = () => {
  const { t } = useTranslation();
  const meetingId = MeetingId.safeParse(useLocalSearchParams<{ meeting?: string }>().meeting);
  if (meetingId.success) return <LoadedTranscript meetingId={meetingId.data} />;
  return (
    <Screen>
      <Heading>{t("transcript.title")}</Heading>
      <Notice message={t("transcript.unavailable")} />
    </Screen>
  );
};
