import { MAX_MEETINGS_PER_DAY, type AgendaView, type MeetingId } from "@kin/shared";
import { router, useFocusEffect, type Href } from "expo-router";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View, type ScrollViewInstance } from "react-native";
import { screenAfterLoading } from "../agenda/core";
import { useDeps } from "../deps";
import { youAndPartner } from "../household/core";
import { useHousehold, useSession } from "../session/SessionProvider";
import { TopicInbox } from "../topics/TopicInbox";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { memberColourOf } from "../ui/core";
import { Tile } from "../ui/Rows";
import { Card, Chip, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { spacing } from "../ui/tokens";
import {
  afterMeetingLoaded,
  afterMeetingStarted,
  meetingIdShown,
  nextMeetingCard,
  type MeetingStartShown,
  type NextMeetingCard,
} from "./core";

const openConsent = (meetingId: MeetingId) =>
  router.push({ pathname: "/consent", params: { meeting: meetingId } });
const openRecorder = (meetingId: MeetingId) =>
  router.push({ pathname: "/record", params: { meeting: meetingId } });
const open = (href: Href) => () => router.push(href);

const MeetingStartNotice = ({ start }: { readonly start: MeetingStartShown }) => {
  const { t } = useTranslation();
  switch (start.kind) {
    case "started":
      return (
        <>
          <Notice message={t("home.meetingStarted")} />
          <Button variant="secondary" label={t("home.record")} onPress={() => openRecorder(start.meetingId)} />
        </>
      );
    case "uploaded":
      return <Notice message={t("home.meetingUploaded")} />;
    case "too-many-meetings-today":
      return <Notice tone="error" message={t("home.tooManyMeetingsToday", { max: MAX_MEETINGS_PER_DAY })} />;
    case "needs-consent":
      return (
        <>
          <Notice message={t("home.consentNeeded")} />
          <Button variant="secondary" label={t("home.giveConsent")} onPress={() => openConsent(start.meetingId)} />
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
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        {card.topicCounts.map(({ memberId, name, colour, count }) => (
          <Chip key={memberId} tone={colour ?? "neutral"} label={t("home.topicsFrom", { count, name })} />
        ))}
        {card.importantDateSoon && (
          <Chip tone="highlight" label={t("home.importantDateSoon", { title: card.importantDateSoon })} />
        )}
      </View>
    </>
  );
};

const TileGlyph = ({ glyph }: { readonly glyph: string }) => <Text variant="bodyStrong">{glyph}</Text>;

const TileRow = ({ children }: { readonly children: ReactNode }) => (
  <View style={{ flexDirection: "row", gap: spacing.md }}>{children}</View>
);

const useNextMeeting = () => {
  const { call } = useSession();
  const [agenda, setAgenda] = useState<AgendaView | undefined>();
  const loadAgenda = useCallback(async () => {
    const loaded = screenAfterLoading(await call((api, token) => api.getAgenda(token)));
    if (loaded?.kind === "loaded") setAgenda(loaded.agenda);
  }, [call]);
  useFocusEffect(
    useCallback(() => {
      loadAgenda();
    }, [loadAgenda]),
  );
  return { agenda, loadAgenda };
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
      if (shown?.kind === "needs-consent") openConsent(shown.meetingId);
      loadAgenda();
    } finally {
      setStarting(false);
    }
  };

  const showTopicInbox = () => scroll.current?.scrollTo({ y: topicInboxAt.current, animated: true });

  return (
    <Screen ref={scroll}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{ flexDirection: "row", gap: spacing.xs }}
        >
          <Avatar name={you.name} colour={memberColourOf(household, you.id)} size="large" />
          <Avatar name={partner.name} colour={memberColourOf(household, partner.id)} size="large" />
        </View>
        <View style={{ flex: 1 }}>
          <Heading level="title">{t("home.welcome", { you: you.name, partner: partner.name })}</Heading>
        </View>
      </View>
      <Card>
        {agenda && <NextMeetingDetails card={nextMeetingCard(agenda, household, clock.now())} />}
        <Button label={t("home.startMeeting")} disabled={starting} onPress={startMeeting} />
        {start && <MeetingStartNotice key={start.kind} start={start} />}
      </Card>
      <TileRow>
        <Tile label={t("home.agenda")} icon={<TileGlyph glyph="≡" />} onPress={open("/agenda")} />
        <Tile label={t("home.toTalkAbout")} icon={<TileGlyph glyph="❝" />} onPress={showTopicInbox} />
      </TileRow>
      <TileRow>
        <Tile label={t("home.schedule")} icon={<TileGlyph glyph="▦" />} onPress={open("/schedule")} />
        <Tile label={t("home.importantDates")} icon={<TileGlyph glyph="♡" />} onPress={open("/important-dates")} />
      </TileRow>
      <View onLayout={({ nativeEvent }) => (topicInboxAt.current = nativeEvent.layout.y)}>
        <TopicInbox you={you.id} />
      </View>
      <TileRow>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" label={t("home.editHousehold")} onPress={open("/household")} />
        </View>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" label={t("home.yourData")} onPress={open("/your-data")} />
        </View>
      </TileRow>
    </Screen>
  );
};
