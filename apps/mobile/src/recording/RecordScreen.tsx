import { MAX_MEETINGS_PER_DAY, MeetingId } from "@kin/shared";
import { router, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AgendaSections, useAgenda } from "../agenda/AgendaSections";
import { agendaTitle } from "../agenda/core";
import { useDeps } from "../deps";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { meterColourOf } from "../ui/colourRoles";
import { memberColourOf } from "../ui/core";
import { Card, Chip, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { ThemeProvider, useTheme } from "../ui/ThemeProvider";
import { radii, sizes, spacing, type MemberColour } from "../ui/tokens";
import {
  canTryAgainAfter,
  elapsedClock,
  noticeToneOf,
  recorderOpening,
  recordingStartAfterSlot,
  uploadEndMessage,
  type RecorderOpening,
  type Recording,
} from "./core";
import { METER_SAMPLE_MILLISECONDS, meterAfter, type MeterBars } from "./level-meter";
import { outsideLinks } from "./outside-links";
import type { AudioRecorder } from "./ports";
import {
  afterStartChecked,
  afterStartOnceLeft,
  recordingToRemoveOnceLeft,
  leavingTheRecorder,
  stageAfterOpening,
  stageAfterRecorderStarted,
  stageAfterStopFailed,
  stageAfterUpload,
  type FinishedStage,
  type OpenedStage,
  type RecorderNotice,
  type RecorderStage,
} from "./stages";
import { uploadRecording } from "./upload-recording";

const openConsent = (meetingId: MeetingId) =>
  router.replace({ pathname: "/consent", params: { meeting: meetingId } });

const Layout = ({ children, footer }: { readonly children: ReactNode; readonly footer?: ReactNode }) => {
  const { t } = useTranslation();
  return (
    <ThemeProvider scheme="dark">
      <StatusBar style="light" />
      <Screen footer={footer}>
        <Heading>{t("record.title")}</Heading>
        {children}
      </Screen>
    </ThemeProvider>
  );
};

const Elapsed = ({ startedAt }: { readonly startedAt: Date }) => {
  const { t } = useTranslation();
  const { clock } = useDeps();
  const [now, setNow] = useState(clock.now());
  useEffect(() => {
    const ticking = setInterval(() => setNow(clock.now()), 1000);
    return () => clearInterval(ticking);
  }, [clock]);
  const time = elapsedClock(now.getTime() - startedAt.getTime());
  return (
    <Text variant="display" tabularNumbers accessibilityLabel={t("record.elapsed", { time })}>
      {time}
    </Text>
  );
};

const LevelMeter = ({
  recorder,
  colour,
}: {
  readonly recorder: AudioRecorder;
  readonly colour: MemberColour | undefined;
}) => {
  const barColour = meterColourOf(useTheme(), colour);
  const [bars, setBars] = useState<MeterBars>([]);
  useEffect(() => {
    const sampling = setInterval(() => {
      const decibels = recorder.decibels();
      setBars((current) => meterAfter(current, decibels));
    }, METER_SAMPLE_MILLISECONDS);
    return () => clearInterval(sampling);
  }, [recorder]);
  if (bars.length === 0) return null;
  return (
    <View
      testID="level-meter"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: sizes.levelMeter.height, flexDirection: "row", alignItems: "flex-end", gap: spacing.sm }}
    >
      {bars.map((level, position) => (
        <View
          key={position}
          style={{
            width: sizes.levelMeter.barWidth,
            height: Math.max(sizes.levelMeter.barMinHeight, level * sizes.levelMeter.height),
            borderRadius: radii.pill,
            backgroundColor: barColour,
          }}
        />
      ))}
    </View>
  );
};

const RecorderState = ({
  label,
  meter,
  children,
}: {
  readonly label: string;
  readonly meter: ReactNode;
  readonly children: ReactNode;
}) => (
  <View style={{ alignItems: "center", gap: spacing.md, paddingVertical: spacing.xxl }}>
    {meter}
    <Chip label={label} align="center" />
    {children}
  </View>
);

const AgendaWhileRecording = () => {
  const { t } = useTranslation();
  const { loaded, load } = useAgenda();
  if (loaded.kind === "loading") return null;
  if (loaded.kind === "unreachable") {
    return (
      <>
        <Notice tone="error" message={t("common.unreachable")} />
        <Button variant="secondary" label={t("common.retry")} onPress={load} />
      </>
    );
  }
  return (
    <Card tone="fill">
      <Heading level="heading">{t(agendaTitle(loaded.agenda))}</Heading>
      <AgendaSections agenda={loaded.agenda} />
    </Card>
  );
};

const stopAndDiscard = (recorder: AudioRecorder) => recorder.stop().then(() => recorder.clearLeftovers());

const releaseOnLeaving = (recorder: AudioRecorder, stage: RecorderStage) => {
  switch (leavingTheRecorder(stage)) {
    case "stop-and-discard":
      stopAndDiscard(recorder);
      return;
    case "discard-held":
      if (stage.kind === "finished" && stage.held) recorder.discard(stage.held);
      return;
    case "cancel-start":
    case "discard-when-upload-ends":
    case "nothing-held":
      return;
  }
};

type StartableStage = Extract<RecorderStage, { kind: "ready" | "starting" }>;

const ReadyView = ({
  stage,
  recordingMember,
  message,
  onStart,
}: {
  readonly stage: StartableStage;
  readonly recordingMember: string;
  readonly message: (key: RecorderNotice) => string;
  readonly onStart: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <>
      <Text>{t("record.ready", { name: recordingMember })}</Text>
      <Button label={t("record.start")} onPress={onStart} disabled={stage.kind === "starting"} />
      {stage.kind === "ready" && stage.notice && <Notice tone="error" message={message(stage.notice)} />}
    </>
  );
};

const RecordingView = ({
  startedAt,
  recorder,
  meterColour,
}: {
  readonly startedAt: Date;
  readonly recorder: AudioRecorder;
  readonly meterColour: MemberColour | undefined;
}) => {
  const { t } = useTranslation();
  return (
    <>
      <RecorderState label={t("record.recording")} meter={<LevelMeter recorder={recorder} colour={meterColour} />}>
        <Elapsed startedAt={startedAt} />
      </RecorderState>
      <AgendaWhileRecording />
    </>
  );
};

const OpenedView = ({
  opening,
  onGiveConsent,
  onRetry,
}: {
  readonly opening: OpenedStage["opening"];
  readonly onGiveConsent: () => void;
  readonly onRetry: () => void;
}) => {
  const { t } = useTranslation();
  switch (opening.kind) {
    case "needs-consent":
      return (
        <>
          <Text>{t("record.consentNeeded")}</Text>
          <Button label={t("record.giveConsent")} onPress={onGiveConsent} />
        </>
      );
    case "unreachable":
      return (
        <>
          <Text>{t("common.unreachable")}</Text>
          <Button label={t("common.retry")} onPress={onRetry} />
        </>
      );
    case "uploaded":
      return <Text>{t("record.uploaded")}</Text>;
    case "meeting-not-found":
      return <Text>{t("consent.meetingNotFound")}</Text>;
  }
};

const FinishedView = ({
  stage: { end, held },
  message,
  onGiveConsent,
  onRetryUpload,
  onDiscard,
}: {
  readonly stage: FinishedStage;
  readonly message: string;
  readonly onGiveConsent: () => void;
  readonly onRetryUpload: (recording: Recording) => void;
  readonly onDiscard: (recording: Recording) => void;
}) => {
  const { t } = useTranslation();
  return (
    <>
      <Notice tone={noticeToneOf(end)} message={message} />
      {end.kind === "consent-needed" && <Button label={t("record.giveConsent")} onPress={onGiveConsent} />}
      {held && canTryAgainAfter(end) && (
        <Button label={t("record.retryUpload")} onPress={() => onRetryUpload(held)} />
      )}
      {held && <Button variant="destructive" label={t("record.discard")} onPress={() => onDiscard(held)} />}
      {held && <Text>{t("record.leavingDiscards")}</Text>}
    </>
  );
};

type RecorderActions = {
  readonly onOpen: () => void;
  readonly onGiveConsent: () => void;
  readonly onStart: () => void;
  readonly onStop: (startedAt: Date) => void;
  readonly onRetryUpload: (recording: Recording) => void;
  readonly onDiscard: (recording: Recording) => void;
};

const RecorderStageView = ({
  stage,
  recorder,
  recordingMember,
  meterColour,
  actions,
}: {
  readonly stage: RecorderStage;
  readonly recorder: AudioRecorder;
  readonly recordingMember: string;
  readonly meterColour: MemberColour | undefined;
  readonly actions: RecorderActions;
}) => {
  const { t } = useTranslation();
  const backHome = <Button variant="secondary" label={t("consent.backHome")} onPress={() => router.dismissTo("/")} />;
  const message = (key: RecorderNotice) => t(key, { max: MAX_MEETINGS_PER_DAY });

  switch (stage.kind) {
    case "opening":
      return <Layout>{null}</Layout>;
    case "opened":
      return (
        <Layout>
          <OpenedView opening={stage.opening} onGiveConsent={actions.onGiveConsent} onRetry={actions.onOpen} />
          {backHome}
        </Layout>
      );
    case "ready":
    case "starting":
      return (
        <Layout>
          <ReadyView stage={stage} recordingMember={recordingMember} message={message} onStart={actions.onStart} />
          {backHome}
        </Layout>
      );
    case "recording":
    case "stopping":
      return (
        <Layout
          footer={
            <Button
              label={t("record.stop")}
              onPress={() => actions.onStop(stage.startedAt)}
              disabled={stage.kind === "stopping"}
            />
          }
        >
          <RecordingView startedAt={stage.startedAt} recorder={recorder} meterColour={meterColour} />
        </Layout>
      );
    case "uploading":
      return (
        <Layout>
          <Text>{t("record.uploading")}</Text>
        </Layout>
      );
    case "finished":
      return (
        <Layout>
          <FinishedView
            stage={stage}
            message={message(uploadEndMessage(stage.end))}
            onGiveConsent={actions.onGiveConsent}
            onRetryUpload={actions.onRetryUpload}
            onDiscard={actions.onDiscard}
          />
          {backHome}
        </Layout>
      );
  }
};

export const RecordScreen = () => {
  const { t } = useTranslation();
  const { call } = useSession();
  const household = useHousehold();
  const { useAudioRecorder, recordingUploader, clock } = useDeps();
  const recorder = useAudioRecorder();
  const meetingId = MeetingId.safeParse(useLocalSearchParams<{ meeting?: string }>().meeting);
  const linked = meetingId.success ? meetingId.data : undefined;
  const [stage, setStage] = useState<RecorderStage>({ kind: "opening" });
  const [startedFor, setStartedFor] = useState<MeetingId>();
  const meeting = startedFor ?? linked;
  const [recordingMember, setRecordingMember] = useState("");
  const stageNow = useRef(stage);
  const left = useRef(false);
  const you = household.members.find((member) => member.you)?.id;

  useEffect(() => {
    stageNow.current = stage;
    outsideLinks.followDuring(stage);
  }, [stage]);

  useEffect(() => {
    const leaving = left;
    return () => {
      leaving.current = true;
      outsideLinks.followAgain();
      releaseOnLeaving(recorder, stageNow.current);
    };
  }, [recorder]);

  const fetchOpening = useCallback(async () => {
    if (!meeting || !you) return { kind: "meeting-not-found" } as const;
    return recorderOpening(await call((api, token) => api.getMeeting(token, meeting)), you);
  }, [call, meeting, you]);

  const show = useCallback((opening: RecorderOpening | undefined) => {
    if (opening?.kind === "ready") setRecordingMember(opening.recordingMember);
    if (opening) setStage(stageAfterOpening(opening));
  }, []);

  useEffect(() => {
    fetchOpening().then(show);
  }, [fetchOpening, show]);

  const open = async () => show(await fetchOpening());

  if (!meeting) {
    return (
      <Layout>
        <Text>{t("consent.meetingNotFound")}</Text>
      </Layout>
    );
  }
  const upload = async (recording: Recording) => {
    setStage({ kind: "uploading", recording });
    const outcome = await uploadRecording({ call, uploader: recordingUploader, recorder }, meeting, recording);
    if (left.current) {
      const toRemove = recordingToRemoveOnceLeft(outcome, recording);
      if (toRemove) await recorder.discard(toRemove);
      return;
    }
    const next = stageAfterUpload(outcome, recording);
    if (next) setStage(next);
  };

  const start = async () => {
    setStartedFor(meeting);
    setStage({ kind: "starting" });
    const checked = afterStartChecked(
      recordingStartAfterSlot(await call((api, token) => api.requestUploadSlot(token, meeting))),
    );
    if (left.current || checked.kind === "session-ended") return;
    if (checked.kind === "show") return setStage(checked.stage);
    const started = await recorder.start();
    if (left.current) {
      if (afterStartOnceLeft(started) === "stop-and-discard") await stopAndDiscard(recorder);
      return;
    }
    setStage(stageAfterRecorderStarted(started, clock.now()));
  };

  const stop = async (startedAt: Date) => {
    setStage({ kind: "stopping", startedAt });
    const stopped = await recorder.stop();
    if (stopped.ok) return upload(stopped.value);
    const failed = stageAfterStopFailed(stopped.error, left.current ? "left" : "on-screen");
    await recorder.clearLeftovers();
    if (failed) setStage(failed);
  };

  const discard = async (recording: Recording) => {
    await recorder.discard(recording);
    setStage({ kind: "ready" });
  };

  return (
    <RecorderStageView
      stage={stage}
      recorder={recorder}
      recordingMember={recordingMember}
      meterColour={you && memberColourOf(household, you)}
      actions={{
        onOpen: open,
        onGiveConsent: () => openConsent(meeting),
        onStart: start,
        onStop: stop,
        onRetryUpload: upload,
        onDiscard: discard,
      }}
    />
  );
};
