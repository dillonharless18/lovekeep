import { MAX_MEETINGS_PER_DAY, type MeetingId } from "@lovekeep/shared";
import { router, type Href } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ScrollViewInstance } from "react-native";
import { ProblemNotice } from "../action-items/ActionItemLine";
import { useDeps } from "../deps";
import { youAndPartner } from "../household/core";
import { inviteCardOnHome } from "../household-invites/inviting";
import { PartnerInviteCard, SomeoneWaitingCard } from "../household-invites/PartnerInviteCard";
import { useSomeoneWaiting } from "../household-invites/useSomeoneWaiting";
import { useRefreshOnReturn } from "../loading/useRefreshOnReturn";
import { heldElsewhereAfter, heldElsewhereText } from "../meetings/held-elsewhere";
import { lookAtTheMeeting } from "../recording/look-at-the-meeting";
import { useKeptRecording, useRecordingNotes } from "../recording/RecordingNotesProvider";
import { useHousehold, useSession } from "../session/SessionProvider";
import { AddTopic, TopicInbox } from "../topics/TopicInbox";
import { useTopicInbox } from "../topics/useTopicInbox";
import { AvatarGroup } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { memberColourOf } from "../ui/core";
import { Icon } from "../ui/Icon";
import { Fill, Row, Tile, TileGrid, TileRow } from "../ui/Rows";
import { Card, Chip, Notice, Screen, ScrollAnchor } from "../ui/Surfaces";
import { Heading } from "../ui/Text";
import {
  addTopicLeads,
  afterMeetingLoaded,
  afterMeetingStarted,
  leadingAction,
  meetingToFollow,
  nextMeetingCard,
  startOnReturn,
  startUntilThrownAway,
  type LeadingAction,
  type MeetingStartNotice,
  type MeetingStartShown,
  type NextMeetingCard,
} from "./core";
import { EndMeeting, type EndingAMeeting } from "./EndMeeting";
import { LastMeeting } from "./LastMeeting";
import { OpenActionItems } from "./OpenActionItems";
import { offersReveal } from "./reveal";
import { RevealPrivateTopics } from "./RevealPrivateTopics";
import { useHomeSections } from "./useHomeSections";
import { useNextMeeting } from "./useNextMeeting";

const open = (href: Href) => router.push(href);
const consentFor = (meetingId: MeetingId): Href => ({ pathname: "/consent", params: { meeting: meetingId } });
const recorderFor = (meetingId: MeetingId): Href => ({ pathname: "/record", params: { meeting: meetingId } });

const StartNotice = ({ notice, partnerName }: { readonly notice: MeetingStartNotice; readonly partnerName: string }) => {
  const { t } = useTranslation();
  switch (notice.kind) {
    case "too-many-meetings-today":
      return <Notice tone="error" message={t("home.tooManyMeetingsToday", { max: MAX_MEETINGS_PER_DAY })} />;
    case "unreachable":
      return <Notice tone="error" message={t("common.unreachable")} />;
    case "on-partners-phone":
    case "on-your-other-phone":
      return <Notice message={heldElsewhereText(t, heldElsewhereAfter(notice.kind, partnerName))} />;
  }
};

const StartMeeting = (props: {
  readonly variant: "primary" | "secondary";
  readonly notice: MeetingStartNotice | undefined;
  readonly partnerName: string;
  readonly starting: boolean;
  readonly onStart: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <>
      <Button variant={props.variant} label={t("home.startMeeting")} disabled={props.starting} onPress={props.onStart} />
      {props.notice && <StartNotice key={props.notice.kind} notice={props.notice} partnerName={props.partnerName} />}
    </>
  );
};

const RecordingKept = ({ meetingId }: { readonly meetingId: MeetingId }) => {
  const { t } = useTranslation();
  return (
    <>
      <Notice message={t("home.recordingKept")} />
      <Button label={t("home.openKeptRecording")} onPress={() => open(recorderFor(meetingId))} />
    </>
  );
};

const NextStep = (props: {
  readonly action: LeadingAction;
  readonly partnerLinked: boolean;
  readonly starting: boolean;
  readonly onStart: () => void;
  readonly ending: EndingAMeeting;
}) => {
  const { t } = useTranslation();
  const { action, partnerLinked, ending, ...starting } = props;
  const start = { ...starting, partnerName: ending.partnerName };
  switch (action.kind) {
    case "pick-when-to-meet":
      return (
        <>
          <Button label={t("home.pickWhenToMeet")} onPress={() => open("/schedule")} />
          <StartMeeting {...start} variant="secondary" notice={action.notice} />
        </>
      );
    case "start-meeting":
      return <StartMeeting {...start} variant="primary" notice={action.notice} />;
    case "add-topic":
    case "not-known-yet":
      return <StartMeeting {...start} variant="secondary" notice={action.notice} />;
    case "agree-to-recording":
      return (
        <>
          <Notice message={t("home.consentNeeded")} />
          <Button label={t("home.giveConsent")} onPress={() => open(consentFor(action.meetingId))} />
          <EndMeeting key={action.meetingId} meetingId={action.meetingId} heldOn={action.heldOn} {...ending} />
        </>
      );
    case "held-elsewhere":
      return (
        <>
          {action.keptRecordingOf && <RecordingKept meetingId={action.keptRecordingOf} />}
          <Notice message={heldElsewhereText(t, action.held)} />
          {offersReveal({ action, partnerLinked }) && <RevealPrivateTopics key={`reveal-${action.meetingId}`} meetingId={action.meetingId} partnerName={ending.partnerName} />}
          <EndMeeting key={action.meetingId} meetingId={action.meetingId} heldOn={action.held} keptRecordingOf={action.keptRecordingOf} {...ending} />
        </>
      );
    case "recording-kept":
      return (
        <>
          <RecordingKept meetingId={action.keptRecordingOf} />
          {action.underWay && (
            <EndMeeting
              key={action.underWay.meetingId}
              meetingId={action.underWay.meetingId}
              heldOn={action.underWay.heldOn}
              keptRecordingOf={action.keptRecordingOf}
              {...ending}
            />
          )}
        </>
      );
    case "record":
      return (
        <>
          <Notice message={t("home.meetingStarted")} />
          <Button label={t("home.record")} onPress={() => open(recorderFor(action.meetingId))} />
          <EndMeeting key={action.meetingId} meetingId={action.meetingId} heldOn={action.heldOn} {...ending} />
        </>
      );
  }
};

const NextMeetingDetails = ({ card }: { readonly card: NextMeetingCard }) => {
  const { t } = useTranslation();
  const hasChips = card.topicCounts.length > 0 || card.importantDateSoon !== undefined;
  return (
    <>
      <Chip label={t(card.when.key, card.when.values)} />
      {card.startsAt && <Heading level="title">{card.startsAt}</Heading>}
      {hasChips && (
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
      )}
    </>
  );
};

export const HomeScreen = () => {
  const { t } = useTranslation();
  const { call, recheck } = useSession();
  useRefreshOnReturn(recheck, "already-loaded");
  const { clock } = useDeps();
  const household = useHousehold();
  const { you, partner } = youAndPartner(household);
  const { agenda, loadAgenda, thrownAway } = useNextMeeting();
  const { lastMeeting, actionItems, actionItemControls, reload, showRetried } = useHomeSections();
  const notes = useRecordingNotes();
  const inbox = useTopicInbox();
  const someoneWaiting = useSomeoneWaiting({ canInvite: !partner.linked });
  const inviteCard = inviteCardOnHome({ partnerLinked: partner.linked, someoneWaiting });
  const [starting, setStarting] = useState(false);
  const [startAnswered, setStart] = useState<MeetingStartShown | undefined>();
  const start = startUntilThrownAway(startAnswered, thrownAway);
  const keptRecordingOf = useKeptRecording()?.attempt.meetingId;
  const meetings = { agendaMeeting: agenda?.meeting, start, keptRecordingOf };
  const action = leadingAction(meetings, clock.now());
  const followedMeetingId = meetingToFollow(meetings);
  const scroll = useRef<ScrollViewInstance>(null);
  const topicInboxAt = useRef(0);

  const loadFollowedMeeting = useCallback(async () => {
    if (!followedMeetingId) return;
    const shown = afterMeetingLoaded(await lookAtTheMeeting(call, notes, followedMeetingId));
    if (shown) setStart(shown);
  }, [call, followedMeetingId, notes]);
  useRefreshOnReturn(loadFollowedMeeting, "loads");
  const forgetRefusal = useCallback(() => setStart(startOnReturn), []);
  useRefreshOnReturn(forgetRefusal, "already-loaded");

  const startMeeting = async () => {
    setStarting(true);
    try {
      if ((await notes.tellLovekeepBeforeStart()) === "lovekeep-unreachable") return setStart({ kind: "unreachable" });
      const shown = afterMeetingStarted(await call((api, token) => api.startMeeting(token)));
      setStart(shown);
      if (shown?.kind === "needs-consent") open(consentFor(shown.meetingId));
      loadAgenda();
    } finally {
      setStarting(false);
    }
  };

  const meetingIsOver = (meetingId: MeetingId) => {
    setStart({ kind: "over", meetingId });
    loadAgenda();
    reload();
  };

  const reloadHome = () => {
    inbox.load();
    loadAgenda();
    reload();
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
      {inviteCard === "someone-waiting" && <SomeoneWaitingCard />}
      <Card>
        {agenda && <NextMeetingDetails card={nextMeetingCard(agenda, household, clock.now())} />}
        <NextStep
          key={action.kind}
          action={action}
          partnerLinked={partner.linked}
          starting={starting}
          onStart={startMeeting}
          ending={{ partnerName: partner.name, onOver: meetingIsOver }}
        />
      </Card>
      <AddTopic inbox={inbox} you={you.id} leads={addTopicLeads(action)} />
      {inviteCard === "offer" && <PartnerInviteCard />}
      {lastMeeting && <LastMeeting lastMeeting={lastMeeting} onRetried={showRetried} onMovedOn={reload} />}
      {actionItems && <OpenActionItems shown={actionItems} {...actionItemControls} />}
      {!actionItems && actionItemControls.problem && <ProblemNotice problem={actionItemControls.problem} />}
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
        <TopicInbox inbox={inbox} you={you.id} onTryAgain={reloadHome} />
      </ScrollAnchor>
      <Row spread>
        <Button variant="secondary" label={t("home.editHousehold")} onPress={() => open("/household")} />
        <Button variant="secondary" label={t("home.yourData")} onPress={() => open("/your-data")} />
      </Row>
    </Screen>
  );
};
