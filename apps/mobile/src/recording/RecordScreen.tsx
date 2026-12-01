import { MAX_MEETINGS_PER_DAY, MeetingId } from "@kin/shared";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AgendaSections, useAgenda } from "../agenda/AgendaSections";
import { agendaTitle } from "../agenda/core";
import { useDeps } from "../deps";
import { useHousehold, useSession } from "../session/SessionProvider";
import { ui } from "../ui/styles";
import {
  canTryAgainAfter,
  elapsedClock,
  recorderOpening,
  recordingStartAfterSlot,
  uploadEndMessage,
  type RecorderOpening,
  type Recording,
} from "./core";
import { outsideLinks } from "./outside-links";
import type { AudioRecorder } from "./ports";
import {
  afterStartChecked,
  afterStartOnceLeft,
  afterStopFailed,
  recordingToRemoveOnceLeft,
  leavingTheRecorder,
  stageAfterOpening,
  stageAfterRecorderFailed,
  stageAfterUpload,
  type FinishedStage,
  type OpenedStage,
  type RecorderNotice,
  type RecorderStage,
} from "./stages";
import { uploadRecording } from "./upload-recording";

const openConsent = (meetingId: MeetingId) =>
  router.replace({ pathname: "/consent", params: { meeting: meetingId } });

const Layout = ({ children }: { readonly children: ReactNode }) => {
  const { t } = useTranslation();
  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content}>
        <Text accessibilityRole="header" style={ui.title}>
          {t("record.title")}
        </Text>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
};

const Button = ({
  label,
  onPress,
  disabled = false,
}: {
  readonly label: string;
  readonly onPress: () => void;
  readonly disabled?: boolean;
}) => (
  <Pressable
    accessibilityRole="button"
    accessibilityState={{ disabled }}
    disabled={disabled}
    onPress={onPress}
    style={ui.button}
  >
    <Text style={ui.buttonLabel}>{label}</Text>
  </Pressable>
);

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
    <Text accessibilityLabel={t("record.elapsed", { time })} style={ui.title}>
      {time}
    </Text>
  );
};

const AgendaWhileRecording = () => {
  const { t } = useTranslation();
  const { loaded, load } = useAgenda();
  if (loaded.kind === "loading") return null;
  if (loaded.kind === "unreachable") {
    return (
      <>
        <Text accessibilityRole="alert" style={ui.error}>
          {t("common.unreachable")}
        </Text>
        <Button label={t("common.retry")} onPress={load} />
      </>
    );
  }
  return (
    <>
      <Text accessibilityRole="header" style={ui.heading}>
        {t(agendaTitle(loaded.agenda))}
      </Text>
      <AgendaSections agenda={loaded.agenda} />
    </>
  );
};

const releaseOnLeaving = (recorder: AudioRecorder, stage: RecorderStage) => {
  switch (leavingTheRecorder(stage)) {
    case "stop-and-discard":
      recorder.stop().then(() => recorder.clearLeftovers());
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
          <Text style={ui.body}>{t("record.consentNeeded")}</Text>
          <Button label={t("record.giveConsent")} onPress={onGiveConsent} />
        </>
      );
    case "unreachable":
      return (
        <>
          <Text style={ui.body}>{t("common.unreachable")}</Text>
          <Button label={t("common.retry")} onPress={onRetry} />
        </>
      );
    case "uploaded":
      return <Text style={ui.body}>{t("record.uploaded")}</Text>;
    case "meeting-not-found":
      return <Text style={ui.body}>{t("consent.meetingNotFound")}</Text>;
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
      <Text accessibilityRole={end.kind === "uploaded" ? "text" : "alert"} style={ui.body}>
        {message}
      </Text>
      {end.kind === "consent-needed" && <Button label={t("record.giveConsent")} onPress={onGiveConsent} />}
      {held && canTryAgainAfter(end) && (
        <Button label={t("record.retryUpload")} onPress={() => onRetryUpload(held)} />
      )}
      {held && <Button label={t("record.discard")} onPress={() => onDiscard(held)} />}
      {held && <Text style={ui.body}>{t("record.leavingDiscards")}</Text>}
    </>
  );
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
        <Text style={ui.body}>{t("consent.meetingNotFound")}</Text>
      </Layout>
    );
  }
  if (stage.kind === "opening") return <Layout>{null}</Layout>;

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
      if (afterStartOnceLeft(started) === "stop-and-discard") await recorder.stop().then(() => recorder.clearLeftovers());
      return;
    }
    setStage(started.ok ? { kind: "recording", startedAt: clock.now() } : stageAfterRecorderFailed(started.error));
  };

  const stop = async (startedAt: Date) => {
    setStage({ kind: "stopping", startedAt });
    const stopped = await recorder.stop();
    if (stopped.ok) return upload(stopped.value);
    const failed = afterStopFailed(stopped.error, left.current ? "left" : "on-screen");
    if (failed.clearLeftovers) await recorder.clearLeftovers();
    if (failed.show) setStage(failed.show);
  };

  const discard = async (recording: Recording) => {
    await recorder.discard(recording);
    setStage({ kind: "ready" });
  };

  const backHome = <Button label={t("consent.backHome")} onPress={() => router.dismissTo("/")} />;
  const giveConsent = () => openConsent(meeting);
  const message = (key: RecorderNotice) => t(key, { max: MAX_MEETINGS_PER_DAY });

  switch (stage.kind) {
    case "opened":
      return (
        <Layout>
          <OpenedView opening={stage.opening} onGiveConsent={giveConsent} onRetry={open} />
          {backHome}
        </Layout>
      );
    case "ready":
    case "starting":
      return (
        <Layout>
          <Text style={ui.body}>{t("record.ready", { name: recordingMember })}</Text>
          <Button label={t("record.start")} onPress={start} disabled={stage.kind === "starting"} />
          {stage.kind === "ready" && stage.notice && (
            <Text accessibilityRole="alert" style={ui.error}>
              {message(stage.notice)}
            </Text>
          )}
          {backHome}
        </Layout>
      );
    case "recording":
    case "stopping":
      return (
        <Layout>
          <Text style={ui.body}>{t("record.recording")}</Text>
          <Elapsed startedAt={stage.startedAt} />
          <Button
            label={t("record.stop")}
            onPress={() => stop(stage.startedAt)}
            disabled={stage.kind === "stopping"}
          />
          <AgendaWhileRecording />
        </Layout>
      );
    case "uploading":
      return (
        <Layout>
          <Text style={ui.body}>{t("record.uploading")}</Text>
        </Layout>
      );
    case "finished":
      return (
        <Layout>
          <FinishedView
            stage={stage}
            message={message(uploadEndMessage(stage.end))}
            onGiveConsent={giveConsent}
            onRetryUpload={upload}
            onDiscard={discard}
          />
          {backHome}
        </Layout>
      );
  }
};
