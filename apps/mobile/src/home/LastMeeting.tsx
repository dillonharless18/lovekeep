import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { meetingDay, summaryOf, type RecordedMeeting } from "../meetings/core";
import { PastMeetingRow } from "../meetings/PastMeetingRow";
import { SummaryLines } from "../meetings/SummaryLines";
import { useHousehold } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Stack } from "../ui/Rows";
import { Card } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import type { LastMeetingShown, SummarizedMeetingShown } from "./core";

const SummarizedMeeting = ({ meeting }: { readonly meeting: SummarizedMeetingShown }) => {
  const { t } = useTranslation();
  const { timeZone, language } = useHousehold();
  return (
    <Card>
      <Text tone="muted">{meetingDay(meeting, timeZone, language)}</Text>
      {meeting.decisions && (
        <>
          <Text variant="label">{t("summary.decisions")}</Text>
          <SummaryLines items={meeting.decisions} none={t("summary.noDecisions")} />
        </>
      )}
      <Button
        variant="secondary"
        label={t("home.readSummary")}
        onPress={() => router.push(summaryOf(meeting.meetingId))}
      />
    </Card>
  );
};

export const LastMeeting = (props: {
  readonly lastMeeting: LastMeetingShown;
  readonly onRetried: (meeting: RecordedMeeting) => void;
  readonly onMovedOn: () => void;
}) => {
  const { t } = useTranslation();
  const { withoutSummary, summarized } = props.lastMeeting;
  return (
    <Stack>
      <Heading level="heading">{t("home.fromLastMeeting")}</Heading>
      {withoutSummary && (
        <PastMeetingRow
          key={withoutSummary.id}
          meeting={withoutSummary}
          onRetried={props.onRetried}
          onMovedOn={props.onMovedOn}
        />
      )}
      {summarized && <SummarizedMeeting meeting={summarized} />}
    </Stack>
  );
};
