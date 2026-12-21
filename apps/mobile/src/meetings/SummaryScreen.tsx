import type { ActionItemView, MeetingId, SummaryView } from "@kin/shared";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import type { KinApi } from "../api/ports";
import { useHousehold } from "../session/SessionProvider";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { memberColourOf } from "../ui/core";
import { Fill, Row } from "../ui/Rows";
import { Card } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { dueDay, meetingDay, ownerShown, transcriptOf } from "./core";
import { MeetingReading } from "./MeetingReading";

const Detail = ({ children }: { readonly children: string }) => (
  <Text variant="small" tone="muted">
    {children}
  </Text>
);

const ActionItemLine = ({ item }: { readonly item: ActionItemView }) => {
  const { t } = useTranslation();
  const household = useHousehold();
  const owner = ownerShown(item.owner, household);
  const due = dueDay(item, household.language);
  return (
    <Row>
      {owner.kind === "member" && (
        <Avatar name={owner.member.name} colour={memberColourOf(household, owner.member.id)} />
      )}
      <Fill>
        <Text>{item.text}</Text>
        {owner.kind === "speaker" && <Detail>{t("summary.speakerOwner", { speaker: owner.speaker })}</Detail>}
        {owner.kind === "no-one" && <Detail>{t("summary.noOwner")}</Detail>}
        {due && <Detail>{t("summary.due", { day: due })}</Detail>}
      </Fill>
    </Row>
  );
};

const Lines = (props: { readonly items: readonly { readonly id: string; readonly text: string }[]; readonly none: string }) =>
  props.items.length === 0 ? (
    <Text tone="muted">{props.none}</Text>
  ) : (
    props.items.map(({ id, text }) => <Text key={id}>{text}</Text>)
  );

const SummarySections = ({ summary }: { readonly summary: SummaryView }) => {
  const { t } = useTranslation();
  const { timeZone, language } = useHousehold();
  return (
    <>
      <Text tone="muted">{meetingDay(summary, timeZone, language)}</Text>
      <Card>
        <Heading level="heading">{t("summary.decisions")}</Heading>
        <Lines items={summary.decisions} none={t("summary.noDecisions")} />
      </Card>
      <Card>
        <Heading level="heading">{t("summary.actionItems")}</Heading>
        {summary.actionItems.length === 0 && <Text tone="muted">{t("summary.noActionItems")}</Text>}
        {summary.actionItems.map((item) => (
          <ActionItemLine key={item.id} item={item} />
        ))}
      </Card>
      <Card tone="highlight">
        <Heading level="heading">{t("summary.memories")}</Heading>
        <Lines items={summary.memories} none={t("summary.noMemories")} />
      </Card>
      <Button variant="secondary" label={t("summary.readTranscript")} onPress={() => router.push(transcriptOf(summary.meetingId))} />
    </>
  );
};

const readSummary = (api: KinApi, sessionToken: string, meetingId: MeetingId) => api.getSummary(sessionToken, meetingId);

export const SummaryScreen = () => {
  const { t } = useTranslation();
  return (
    <MeetingReading title={t("summary.title")} unavailable={t("summary.unavailable")} read={readSummary}>
      {(summary) => <SummarySections summary={summary} />}
    </MeetingReading>
  );
};
