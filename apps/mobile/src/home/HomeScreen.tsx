import { MAX_MEETINGS_PER_DAY, type MeetingId } from "@kin/shared";
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ScrollViewInstance } from "react-native";
import { useDeps } from "../deps";
import { youAndPartner } from "../household/core";
import { useHousehold, useSession } from "../session/SessionProvider";
import { TopicInbox } from "../topics/TopicInbox";
import { AvatarGroup } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { memberColourOf } from "../ui/core";
import { Icon } from "../ui/Icon";
import { Fill, Row, Tile, TileGrid, TileRow } from "../ui/Rows";
import { Card, Chip, Notice, Screen, ScrollAnchor } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import {
  afterMeetingLoaded,
  afterMeetingStarted,
  meetingIdShown,
  nextMeetingCard,
  type MeetingStartShown,
  type NextMeetingCard,
} from "./core";
import { useNextMeeting } from "./useNextMeeting";
import { recordedMeetingShown, summaryOf, type RecordedMeeting } from "../meetings/core";

const open = (href: Href) => router.push(href);
const consentFor = (meetingId: MeetingId): Href => ({ pathname: "/consent", params: { meeting: meetingId } });
const recorderFor = (meetingId: MeetingId): Href => ({ pathname: "/record", params: { meeting: meetingId } });

const RecordedMeetingNotice = ({ meeting }: { readonly meeting: RecordedMeeting }) => {
  const { t } = useTranslation();
  const { key, flagged, summaryId, reasonKey } = recordedMeetingShown(meeting);
  return (
    <>
      <Notice tone={flagged ? "error" : undefined} message={t(`${key}.notice`)} />
      {reasonKey && <Text tone="muted">{t(reasonKey)}</Text>}
      {summaryId && (
        <Button variant="secondary" label={t("home.readSummary")} onPress={() => open(summaryOf(summaryId))} />
      )}
    </>
  );
};

const MeetingStartNotice = ({ start }: { readonly start: MeetingStartShown }) => {
  const { t } = useTranslation();
  switch (start.kind) {
    case "started":
      return (
        <>
          <Notice message={t("home.meetingStarted")} />
          <Button variant="secondary" label={t("home.record")} onPress={() => open(recorderFor(start.meetingId))} />
        </>
      );
    case "recorded":
      return <RecordedMeetingNotice meeting={start.meeting} />;
    case "too-many-meetings-today":
      return <Notice tone="error" message={t("home.tooManyMeetingsToday", { max: MAX_MEETINGS_PER_DAY })} />;
    case "needs-consent":
      return (
        <>
          <Notice message={t("home.consentNeeded")} />
          <Button
            variant="secondary"
            label={t("home.giveConsent")}
            onPress={() => open(consentFor(start.meetingId))}
          />
        </>
      );
    case "unreachable":
      return <Notice tone="error" message={t("common.unreachable")} />;
  }
};

const NextMeetingDetails = ({ card }: { readonly card: NextMeetingCard }) => {
  const { t } = useTranslation();
  return (
    <>
      <Chip label={t(card.when.key, card.when.values)} />
      {card.startsAt && <Heading level="title">{card.startsAt}</Heading>}
      <Row wrap>
        {card.topicCounts.map(({ memberId, name, tone, count }) => (
          <Chip key={memberId} tone={tone} label={t("home.topicsFrom", { count, name })} />
        ))}
        {card.importantDateSoon && (
          <Chip
            tone="highlight"
            label={t("home.importantDateSoon", { kind: t(`importantDates.kinds.${card.importantDateSoon}`) })}
          />
        )}
      </Row>
    </>
  );
};

export const HomeScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const { clock } = useDeps();
  const household = useHousehold();
  const { you, partner } = youAndPartner(household);
  const { agenda, loadAgenda } = useNextMeeting();
  const [starting, setStarting] = useState(false);
  const [start, setStart] = useState<MeetingStartShown | undefined>();
  const shownMeetingId = meetingIdShown(start);
  const scroll = useRef<ScrollViewInstance>(null);
  const topicInboxAt = useRef(0);

  useFocusEffect(
    useCallback(() => {
      if (!shownMeetingId) return;
      call((api, token) => api.getMeeting(token, shownMeetingId)).then((loaded) => {
        const shown = afterMeetingLoaded(loaded);
        if (shown) setStart(shown);
      });
    }, [call, shownMeetingId]),
  );

  const startMeeting = async () => {
    setStarting(true);
    try {
      const shown = afterMeetingStarted(await call((api, token) => api.startMeeting(token)));
      setStart(shown);
      if (shown?.kind === "needs-consent") open(consentFor(shown.meetingId));
      loadAgenda();
    } finally {
      setStarting(false);
    }
  };

  const showTopicInbox = () => scroll.current?.scrollTo({ y: topicInboxAt.current, animated: true });

  return (
    <Screen ref={scroll}>
      <Row>
        <AvatarGroup
          size="large"
          members={[you, partner].map(({ id, name }) => ({ name, colour: memberColourOf(household, id) }))}
        />
        <Fill>
          <Heading level="title">{t("home.welcome", { you: you.name, partner: partner.name })}</Heading>
        </Fill>
      </Row>
      <Card>
        {agenda && <NextMeetingDetails card={nextMeetingCard(agenda, household, clock.now())} />}
        <Button label={t("home.startMeeting")} disabled={starting} onPress={startMeeting} />
        {start && <MeetingStartNotice key={start.kind} start={start} />}
      </Card>
      <TileGrid>
        <TileRow>
          <Tile label={t("home.agenda")} icon={<Icon name="agenda" />} onPress={() => open("/agenda")} />
          <Tile label={t("home.toTalkAbout")} icon={<Icon name="toTalkAbout" />} onPress={showTopicInbox} />
        </TileRow>
        <TileRow>
          <Tile label={t("home.schedule")} icon={<Icon name="schedule" />} onPress={() => open("/schedule")} />
          <Tile
            label={t("home.importantDates")}
            icon={<Icon name="importantDates" />}
            onPress={() => open("/important-dates")}
          />
        </TileRow>
        <TileRow>
          <Tile label={t("home.pastMeetings")} icon={<Icon name="pastMeetings" />} onPress={() => open("/meetings")} />
          <Tile
            label={t("home.actionItems")}
            icon={<Icon name="actionItems" />}
            onPress={() => open("/action-items")}
          />
        </TileRow>
      </TileGrid>
      <ScrollAnchor onPlaced={(y) => (topicInboxAt.current = y)}>
        <TopicInbox you={you.id} />
      </ScrollAnchor>
      <Row spread>
        <Button variant="secondary" label={t("home.editHousehold")} onPress={() => open("/household")} />
        <Button variant="secondary" label={t("home.yourData")} onPress={() => open("/your-data")} />
      </Row>
    </Screen>
  );
};
