import { MeetingId, type ActionItemView, type SummaryView } from "@kin/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useLoadedScreen } from "../loading/useLoadedScreen";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { memberColourOf } from "../ui/core";
import { Fill, Row, Stack } from "../ui/Rows";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { UnreachableNotice } from "../ui/UnreachableNotice";
import { dueDay, meetingDay, ownerShown, readingAfterLoading } from "./core";

const openTranscript = (meetingId: MeetingId) =>
  router.push({ pathname: "/transcript", params: { meeting: meetingId } });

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
      <Stack gap="sm">
        <Heading>{t("summary.title")}</Heading>
        <Text tone="muted">{meetingDay(summary, timeZone, language)}</Text>
      </Stack>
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
      <Button variant="secondary" label={t("summary.readTranscript")} onPress={() => openTranscript(summary.meetingId)} />
    </>
  );
};

const SummaryUnavailable = () => {
  const { t } = useTranslation();
  return (
    <Screen>
      <Heading>{t("summary.title")}</Heading>
      <Notice message={t("summary.unavailable")} />
    </Screen>
  );
};

const summaryAfterLoading = readingAfterLoading<SummaryView>;

const LoadedSummary = ({ meetingId }: { readonly meetingId: MeetingId }) => {
  const { t } = useTranslation();
  const { call } = useSession();
  const fetchSummary = useCallback(() => call((api, token) => api.getSummary(token, meetingId)), [call, meetingId]);
  const { loaded, load } = useLoadedScreen(fetchSummary, summaryAfterLoading);

  switch (loaded.kind) {
    case "loading":
      return null;
    case "unavailable":
      return <SummaryUnavailable />;
    case "unreachable":
      return (
        <Screen>
          <Heading>{t("summary.title")}</Heading>
          <UnreachableNotice onRetry={load} />
        </Screen>
      );
    case "loaded":
      return (
        <Screen>
          <SummarySections summary={loaded.value} />
        </Screen>
      );
  }
};

export const SummaryScreen = () => {
  const meetingId = MeetingId.safeParse(useLocalSearchParams<{ meeting?: string }>().meeting);
  return meetingId.success ? <LoadedSummary meetingId={meetingId.data} /> : <SummaryUnavailable />;
};
