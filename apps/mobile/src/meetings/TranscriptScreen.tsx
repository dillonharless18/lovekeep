import type { MeetingId, Transcript } from "@lovekeep/shared";
import { useTranslation } from "react-i18next";
import type { LovekeepApi } from "../api/ports";
import { Stack } from "../ui/Rows";
import { Text } from "../ui/Text";
import { MeetingReading } from "./MeetingReading";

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

const readTranscript = (api: LovekeepApi, sessionToken: string, meetingId: MeetingId) =>
  api.getTranscript(sessionToken, meetingId);

export const TranscriptScreen = () => {
  const { t } = useTranslation();
  return (
    <MeetingReading title={t("transcript.title")} unavailable={t("transcript.unavailable")} read={readTranscript}>
      {(transcript) => <TranscriptSegments transcript={transcript} />}
    </MeetingReading>
  );
};
