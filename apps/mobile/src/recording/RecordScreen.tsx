import { MAX_MEETINGS_PER_DAY, MeetingId } from "@lovekeep/shared";
import { router, Stack as NavigationStack, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AgendaSections, useAgenda } from "../agenda/AgendaSections";
import { agendaTitle } from "../agenda/core";
import { useDeps } from "../deps";
import { useRefreshOnReturn } from "../loading/useRefreshOnReturn";
import { heldElsewhereText } from "../meetings/held-elsewhere";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { memberColourOf, type MeterBars } from "../ui/core";
import { LevelMeter } from "../ui/LevelMeter";
import { CentredStage, Stack } from "../ui/Rows";
import { Card, Chip, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { ThemeProvider } from "../ui/ThemeProvider";
import type { MemberColour } from "../ui/tokens";
import {
  discardProblemMessage,
  elapsedClock,
  finishedMessage,
  heldDiscardQuestion,
  mayBeSentAgain,
  noticeToneOf,
  recorderOpening,
  recordingStartAfterSlot,
  tellsLovekeepOf,
  type HeldDiscard,
  type HeldMessage,
  type RecorderFailure,
  type RecorderOpening,
  type Recording,
} from "./core";
import { leftBehindNow, nothingLeftBehind, recorderDiscardUnderWay, recorderStartUnderWay, recorderStopUnderWay, type WaitEnd } from "./left-behind";
import { METER_SAMPLE_MILLISECONDS, meterAfter } from "./level-meter";
import { recorderNow } from "./recorder-now";
import type { AudioRecorder } from "./ports";
import type { DiscardAnswer } from "./notes";
import { lookAtTheMeeting } from "./look-at-the-meeting";
import { openUploadSlot } from "./open-upload-slot";
import { settleNote, type RecordingAttempt, type UnsentRecording } from "./recording-notes";
import { recordingsGivenUp } from "./recordings-given-up";
import { useRecordingNotes } from "./RecordingNotesProvider";
import { unreachableIfSlow } from "./unreachable-if-slow";
import {
  afterBackHomePressed,
  afterStartChecked,
  afterStartOnceLeft,
  leavingTheRecorder,
  loadsAgainOnReturn,
  looksAtTheMeeting,
  stageAfterOpening,
  stageAfterOpeningLoaded,
  recordedMsAt,
  afterCaptureChecked,
  afterStopFailed,
  afterStopped,
  stageAfterDiscardAsked,
  stageAfterDiscardTold,
  stageAfterHeldDiscardAsked,
  stageAfterMeetingLookedAt,
  stageAfterPaused,
  stageAfterResumed,
  stageAfterReturn,
  stageAfterRecorderStarted,
  stageAfterSafeAnswer,
  stageAfterUpload,
  stageOnArrival,
  stageOnceKeptChanges,
  stageOnStartPressed,
  stageWithKept,
  stageWhileOpeningWaits,
  stageWhileStartWaits,
  mayDiscardHeld,
  mayStart,
  mayStop,
  swipeMayLeave,
  waitMessage,
  type Capture,
  type CaptureCheck,
  type FinishedStage,
  type HeldDiscardStage,
  type OpenedStage,
  type RecorderNotice,
  type RecorderStage,
} from "./stages";
import { uploadRecording } from "./upload-recording";
import { uploadUnderWay } from "./upload-under-way";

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

const goHome = () => router.dismissTo("/");

const BackHome = ({ onPress }: { readonly onPress: () => void }) => {
  const { t } = useTranslation();
  return <Button variant="secondary" label={t("consent.backHome")} onPress={onPress} />;
};

const CAPTURE_CHECK_MILLISECONDS = 1000;

const CaptureChecker = ({
  stage,
  recorder,
  onChecked,
}: {
  readonly stage: RecorderStage;
  readonly recorder: AudioRecorder;
  readonly onChecked: (checkedStage: RecorderStage, checked: CaptureCheck) => void;
}) => {
  const { clock } = useDeps();
  const latest = useRef({ stage, onChecked });
  useEffect(() => {
    latest.current = { stage, onChecked };
  });
  useEffect(() => {
    const checkingCapture = setInterval(() => {
      const { stage: checkedStage, onChecked: report } = latest.current;
      report(checkedStage, afterCaptureChecked(checkedStage, recorder.capturing(), clock.now()));
    }, CAPTURE_CHECK_MILLISECONDS);
    return () => clearInterval(checkingCapture);
  }, [recorder, clock]);
  return null;
};

const Elapsed = ({ capture }: { readonly capture: Capture }) => {
  const { t } = useTranslation();
  const { clock } = useDeps();
  const [now, setNow] = useState(clock.now());
  useEffect(() => {
    const ticking = setInterval(() => setNow(clock.now()), 1000);
    return () => clearInterval(ticking);
  }, [clock]);
  const time = elapsedClock(recordedMsAt(capture, now));
  const label = capture.kind === "running" ? t("record.elapsed", { time }) : t("record.pausedAt", { time });
  return (
    <Text variant="display" tabularNumbers accessibilityLabel={label}>
      {time}
    </Text>
  );
};

const RecorderLevel = ({
  recorder,
  colour,
}: {
  readonly recorder: AudioRecorder;
  readonly colour: MemberColour | undefined;
}) => {
  const [bars, setBars] = useState<MeterBars>([]);
  useEffect(() => {
    const sampling = setInterval(() => {
      const decibels = recorder.decibels();
      setBars((current) => meterAfter(current, decibels));
    }, METER_SAMPLE_MILLISECONDS);
    return () => clearInterval(sampling);
  }, [recorder]);
  return <LevelMeter bars={bars} colour={colour} />;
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
  <CentredStage>
    {meter}
    <Chip label={label} align="center" />
    {children}
  </CentredStage>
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

const stopAndDiscard = (recorder: AudioRecorder) =>
  recorderDiscardUnderWay.during(recorder.stop().then(() => recorder.clearLeftovers()));

const releaseOnLeaving = (recorder: AudioRecorder, stage: RecorderStage, thrownAway: () => void) => {
  if (leavingTheRecorder(stage).kind !== "stop-and-discard") return;
  stopAndDiscard(recorder);
  thrownAway();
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
      {stage.kind === "starting" && stage.waitsFor && <Text>{t(waitMessage(stage.waitsFor))}</Text>}
      {stage.kind === "ready" && stage.notice && <Notice tone="error" message={message(stage.notice)} />}
    </>
  );
};

const RecordingView = ({
  capture,
  recorder,
  meterColour,
}: {
  readonly capture: Capture;
  readonly recorder: AudioRecorder;
  readonly meterColour: MemberColour | undefined;
}) => {
  const { t } = useTranslation();
  const running = capture.kind === "running";
  return (
    <>
      <RecorderState
        label={running ? t("record.recording") : t("record.paused")}
        meter={<RecorderLevel recorder={recorder} colour={meterColour} />}
      >
        <Elapsed capture={capture} />
      </RecorderState>
      {capture.kind === "paused" && capture.by === "system" && (
        <Notice tone="info" message={t("record.pausedByPhone")} />
      )}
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
    case "held-elsewhere":
      return <Text>{heldElsewhereText(t, opening.held)}</Text>;
    case "ended":
      return <Text>{t("consent.meetingNotInProgress")}</Text>;
    case "uploaded":
      return <Text>{t("record.uploaded")}</Text>;
    case "meeting-not-found":
      return <Text>{t("consent.meetingNotFound")}</Text>;
  }
};

const FinishedView = ({
  stage,
  message,
  onGiveConsent,
  onRetryUpload,
  onHeldDiscardAsked,
  onBackHome,
}: {
  readonly stage: FinishedStage;
  readonly message: string;
  readonly onGiveConsent: () => void;
  readonly onRetryUpload: () => void;
  readonly onHeldDiscardAsked: () => void;
  readonly onBackHome: () => void;
}) => {
  const { t } = useTranslation();
  const { end, held, discardProblem } = stage;
  const looking = looksAtTheMeeting(stage);
  return (
    <>
      <Notice tone={noticeToneOf(end)} message={message} />
      {end.kind === "consent-needed" && <Button label={t("record.giveConsent")} onPress={onGiveConsent} />}
      {held && mayBeSentAgain(end) && <Button label={t("record.retryUpload")} disabled={looking} onPress={onRetryUpload} />}
      {held && <Button variant="destructive" label={t("record.discard")} disabled={looking} onPress={onHeldDiscardAsked} />}
      {discardProblem && <Notice tone="error" message={t(discardProblemMessage(discardProblem))} />}
      {held && mayBeSentAgain(end) && <Text>{t("record.keptIfYouLeave")}</Text>}
      <BackHome onPress={onBackHome} />
    </>
  );
};

const RecordingControls = ({
  stage,
  actions,
}: {
  readonly stage: Extract<RecorderStage, { kind: "recording" | "confirming-discard" | "stopping" }>;
  readonly actions: RecorderActions;
}) => {
  const { t } = useTranslation();
  if (stage.kind === "confirming-discard") {
    return (
      <DestructiveQuestion
        asks="discard-while-recording"
        text={t("record.discardQuestion")}
        onKeep={actions.onKeep}
        onConfirm={() => actions.onDiscardConfirmed(stage.capture)}
      />
    );
  }
  const running = stage.capture.kind === "running";
  const stopping = stage.kind === "stopping";
  return (
    <Stack>
      <Button
        variant="secondary"
        label={running ? t("record.pause") : t("record.resume")}
        onPress={running ? actions.onPause : actions.onResume}
        disabled={stopping}
      />
      <Button label={t("record.stop")} onPress={() => actions.onStop(stage.capture)} disabled={stopping} />
      <Button
        variant="destructive"
        label={t("record.discard")}
        onPress={actions.onDiscardAsked}
        disabled={stopping}
      />
    </Stack>
  );
};

type RecorderActions = {
  readonly onBackHome: () => void;
  readonly onOpen: () => void;
  readonly onGiveConsent: () => void;
  readonly onStart: () => void;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onStop: (capture: Capture) => void;
  readonly onCaptureChecked: (checkedStage: RecorderStage, checked: CaptureCheck) => void;
  readonly onRetryUpload: () => void;
  readonly onDiscardAsked: () => void;
  readonly onHeldDiscardAsked: () => void;
  readonly onKeep: () => void;
  readonly onDiscardConfirmed: (capture: Capture) => void;
  readonly onHeldDiscardConfirmed: (asked: HeldDiscardStage) => void;
  readonly onLeaveDuringUploadConfirmed: () => void;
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
  const message = (key: RecorderNotice | HeldMessage) => t(key, { max: MAX_MEETINGS_PER_DAY });

  switch (stage.kind) {
    case "opening":
      return (
        <Layout>
          <BackHome onPress={actions.onBackHome} />
        </Layout>
      );
    case "waiting":
      return (
        <Layout>
          <Text>{t(waitMessage(stage.waitsFor))}</Text>
          <BackHome onPress={actions.onBackHome} />
        </Layout>
      );
    case "opened":
      return (
        <Layout>
          <OpenedView opening={stage.opening} onGiveConsent={actions.onGiveConsent} onRetry={actions.onOpen} />
          <BackHome onPress={actions.onBackHome} />
        </Layout>
      );
    case "ready":
    case "starting":
      return (
        <Layout>
          <ReadyView stage={stage} recordingMember={recordingMember} message={message} onStart={actions.onStart} />
          <BackHome onPress={actions.onBackHome} />
        </Layout>
      );
    case "recording":
    case "confirming-discard":
    case "stopping":
      return (
        <Layout footer={<RecordingControls stage={stage} actions={actions} />}>
          {stage.kind !== "stopping" && (
            <CaptureChecker stage={stage} recorder={recorder} onChecked={actions.onCaptureChecked} />
          )}
          <RecordingView capture={stage.capture} recorder={recorder} meterColour={meterColour} />
        </Layout>
      );
    case "uploading":
      return (
        <Layout>
          <Text>{t("record.uploading")}</Text>
          <BackHome onPress={actions.onBackHome} />
        </Layout>
      );
    case "confirming-leave-during-upload":
      return (
        <Layout>
          <Text>{t("record.uploading")}</Text>
          <DestructiveQuestion
            asks="leave-during-upload"
            text={t("record.leaveDuringUploadQuestion")}
            onKeep={actions.onKeep}
            onConfirm={actions.onLeaveDuringUploadConfirmed}
          />
        </Layout>
      );
    case "finished":
      return (
        <Layout>
          <FinishedView
            stage={stage}
            message={message(finishedMessage(stage))}
            onGiveConsent={actions.onGiveConsent}
            onRetryUpload={actions.onRetryUpload}
            onHeldDiscardAsked={actions.onHeldDiscardAsked}
            onBackHome={actions.onBackHome}
          />
        </Layout>
      );
    case "discarded":
      return (
        <Layout>
          <Notice tone="info" message={t(stage.news ?? "record.goneFromPhone")} />
          <BackHome onPress={actions.onBackHome} />
        </Layout>
      );
    case "confirming-held-discard":
      return (
        <Layout>
          <Notice tone={noticeToneOf(stage.end)} message={message(finishedMessage(stage))} />
          <DestructiveQuestion
            asks="discard-held-recording"
            text={t(heldDiscardQuestion(stage.discard))}
            onKeep={actions.onKeep}
            onConfirm={() => actions.onHeldDiscardConfirmed(stage)}
          />
        </Layout>
      );
  }
};

export const RecordScreen = () => {
  const { t } = useTranslation();
  const { call, householdHeld } = useSession();
  const household = useHousehold();
  const { useAudioRecorder, recordingUploader, clock } = useDeps();
  const recorder = useAudioRecorder();
  const notes = useRecordingNotes();
  const { tellLovekeepBeforeStart, kept: keptRecording, onKeptChange } = notes;
  const meetingId = MeetingId.safeParse(useLocalSearchParams<{ meeting?: string }>().meeting);
  const linked = meetingId.success ? meetingId.data : undefined;
  const [stage, setStage] = useState(() => stageOnArrival(leftBehindNow()));
  const [startedFor, setStartedFor] = useState<MeetingId>();
  const meeting = startedFor ?? linked;
  const [recordingMember, setRecordingMember] = useState("");
  const stageNow = useRef(stage);
  const left = useRef(false);
  const attemptNow = useRef<RecordingAttempt | undefined>(undefined);
  const throwAway = useRef(async (): Promise<DiscardAnswer | undefined> => undefined);
  const you = household.members.find((member) => member.you)?.id;

  useLayoutEffect(() => {
    stageNow.current = stage;
  }, [stage]);

  useEffect(() => {
    recorderNow.shows(stage);
  }, [stage]);

  useEffect(() => {
    return onKeptChange(() => {
      const kept = keptRecording();
      if (kept) setStage((current) => stageOnceKeptChanges(current, kept));
    });
  }, [keptRecording, onKeptChange]);

  useEffect(() => {
    throwAway.current = async () => attemptNow.current && notes.thrownAway(attemptNow.current);
  }, [notes]);

  useEffect(() => {
    const leaving = left;
    return () => {
      leaving.current = true;
      recorderNow.screenLeft();
      releaseOnLeaving(recorder, stageNow.current, throwAway.current);
    };
  }, [recorder]);

  const loadOpening = useCallback(async () => {
    if (!meeting || !you) return { kind: "meeting-not-found" } as const;
    return recorderOpening(await unreachableIfSlow(call((api, token) => api.getMeeting(token, meeting))), you);
  }, [call, meeting, you]);

  const fetchOpening = useCallback(
    async () => ((await tellLovekeepBeforeStart()) === "lovekeep-unreachable" ? ({ kind: "unreachable" } as const) : loadOpening()),
    [loadOpening, tellLovekeepBeforeStart],
  );

  const show = useCallback((opening: RecorderOpening | undefined, stageAfter = stageAfterOpeningLoaded) => {
    if (opening?.kind === "ready") setRecordingMember(opening.recordingMember);
    if (opening) setStage((current) => stageAfter(current, opening));
  }, []);

  const waitBeforeOpening = useCallback(
    () => nothingLeftBehind((leftBehind) => setStage((current) => stageWhileOpeningWaits(current, leftBehind))),
    [],
  );

  const moveTo = useCallback((next: RecorderStage) => {
    stageNow.current = next;
    setStage(next);
  }, []);

  const showKept = useCallback(() => {
    const kept = keptRecording();
    if (!kept) return false;
    attemptNow.current = kept.attempt;
    setStartedFor(kept.attempt.meetingId);
    moveTo(stageWithKept(kept));
    return true;
  }, [keptRecording, moveTo]);

  const openUnlessKept = useCallback(
    async (stageAfter?: typeof stageAfterReturn) => {
      if (loadsAgainOnReturn(stageNow.current) && showKept()) return;
      show(await fetchOpening(), stageAfter);
    },
    [fetchOpening, show, showKept],
  );

  useEffect(() => {
    let gone = false;
    const openOnceNothingIsLeftBehind = async () => {
      const waited = await waitBeforeOpening();
      if (!gone && waited !== "released") await openUnlessKept();
    };
    openOnceNothingIsLeftBehind();
    return () => {
      gone = true;
    };
  }, [openUnlessKept, waitBeforeOpening]);

  const openAgainOnReturn = useCallback(async () => {
    if ((await waitBeforeOpening()) === "released") return;
    if (!left.current && loadsAgainOnReturn(stageNow.current)) await openUnlessKept(stageAfterReturn);
  }, [openUnlessKept, waitBeforeOpening]);
  useRefreshOnReturn(openAgainOnReturn, "already-loaded");

  const open = async () => show(await fetchOpening());

  if (!meeting) {
    return (
      <Layout>
        <Text>{t("consent.meetingNotFound")}</Text>
        <BackHome onPress={goHome} />
      </Layout>
    );
  }
  const uploadToItsEnd = async (unsent: UnsentRecording) => {
    const { recording } = unsent;
    moveTo({ kind: "uploading", recording });
    const outcome = await uploadRecording({ call, householdHeld, uploader: recordingUploader, recorder, notes }, unsent);
    const next = left.current ? undefined : stageAfterUpload(outcome, recording);
    if (next) moveTo(next);
  };

  const upload = (unsent: UnsentRecording) => uploadUnderWay.during(uploadToItsEnd(unsent));

  const uploadStopped = async (recording: Recording) => {
    const attempt = attemptNow.current;
    if (attempt) await upload({ attempt, recording, slotToFollow: attempt.slotNumber });
  };

  const uploadKept = async () => {
    const kept = keptRecording();
    if (kept) await upload(kept);
  };

  const startRecorder = async (slotNumber: number) => {
    const attempt = notes.attempt(meeting, slotNumber);
    attemptNow.current = attempt;
    const started = await recorder.start();
    if (left.current) {
      if (afterStartOnceLeft(started).kind === "stop-and-discard") await stopAndDiscard(recorder);
      await notes.nothingToTell(attempt);
      return;
    }
    moveTo(stageAfterRecorderStarted(started, clock.now()));
    await (started.ok ? notes.holding(attempt) : notes.nothingToTell(attempt));
  };

  const answeredSoon: typeof call = (request) => unreachableIfSlow(call(request));
  const lookSoon = () => unreachableIfSlow(lookAtTheMeeting(call, notes, meeting));

  const startAfter = async (whatWasLeftBehind: Promise<WaitEnd>) => {
    if ((await whatWasLeftBehind) === "released" || left.current || showKept()) return;
    const opening = await loadOpening();
    if (left.current || !opening) return;
    if (opening.kind !== "ready") return setStage(stageAfterOpening(opening));
    const slot = await openUploadSlot({ call: answeredSoon, look: lookSoon }, meeting, { after: opening.uploadSlotNumber }, () => !left.current);
    const checked = afterStartChecked(recordingStartAfterSlot(slot));
    if (left.current || checked.kind === "session-ended") return;
    if (checked.kind === "show") return setStage(checked.stage);
    await startRecorder(checked.slotNumber);
  };

  const start = async () => {
    if (!mayStart(stageNow.current)) return;
    recorderNow.countStart();
    setStartedFor(meeting);
    moveTo(stageOnStartPressed(leftBehindNow()));
    const whatWasLeftBehind = nothingLeftBehind((leftBehind) =>
      setStage((current) => stageWhileStartWaits(current, leftBehind)),
    );
    await recorderStartUnderWay.during(startAfter(whatWasLeftBehind));
  };

  const settleFailedStop = async (failure: Extract<RecorderFailure, "unavailable">) => {
    const after = afterStopFailed(failure, left.current ? "left" : "on-screen");
    if (attemptNow.current) await settleNote(notes, attemptNow.current, after.fate);
    if (after.fate === "nothing-recorded") setStage(after.stage);
  };

  const stopThenHandOver = async () => {
    const givenUpBefore = recordingsGivenUp.times();
    const stopped = await recorder.stop();
    const after = afterStopped(stopped, recordingsGivenUp.times() === givenUpBefore ? "carried-on" : "given-up");
    if (after.kind === "upload") {
      void uploadStopped(after.recording);
      return;
    }
    await recorder.clearLeftovers();
    void settleFailedStop(after.failure);
  };

  const stop = async (capture: Capture) => {
    if (!mayStop(stageNow.current)) return;
    moveTo({ kind: "stopping", capture });
    await recorderStopUnderWay.during(stopThenHandOver());
  };

  const captureChecked = (checkedStage: RecorderStage, checked: CaptureCheck) => {
    if (checked.kind === "stop-and-upload") return stageNow.current === checkedStage && stop(checked.capture);
    setStage((current) => (current === checkedStage ? checked.stage : current));
  };

  const pause = async () => {
    const paused = await recorder.pause();
    setStage((current) => stageAfterPaused(current, paused, clock.now()));
  };

  const resume = async () => {
    const resumed = await recorder.resume();
    setStage((current) => stageAfterResumed(current, resumed, clock.now()));
  };

  const tellOfDiscard = async (discard: HeldDiscard) => {
    const answer = await throwAway.current();
    setStage((current) => stageAfterDiscardTold(current, { answer, discard }));
  };

  const discardConfirmed = async (capture: Capture) => {
    if (!mayStop(stageNow.current)) return;
    moveTo({ kind: "stopping", capture });
    await stopAndDiscard(recorder);
    moveTo({ kind: "discarded" });
    await tellOfDiscard("ends-the-meeting");
  };

  const heldDiscardAsked = async () => {
    const asked = stageAfterHeldDiscardAsked(stageNow.current);
    moveTo(asked);
    if (!looksAtTheMeeting(asked)) return;
    const looked = await lookSoon();
    setStage((current) => stageAfterMeetingLookedAt(current, looked));
  };

  const heldDiscardConfirmed = async ({ held, discard }: HeldDiscardStage) => {
    if (!mayDiscardHeld(stageNow.current)) return;
    moveTo({ kind: "discarded" });
    await recorder.discard(held);
    if (tellsLovekeepOf(discard)) return tellOfDiscard(discard);
    if (attemptNow.current) await notes.nothingToTell(attemptNow.current);
  };

  const backHome = () => {
    if (afterBackHomePressed(stageNow.current).kind === "go-home") return goHome();
    setStage((current) => {
      const now = afterBackHomePressed(current);
      return now.kind === "stay" ? now.stage : current;
    });
  };

  return (
    <>
      <NavigationStack.Screen options={{ gestureEnabled: swipeMayLeave(stage) }} />
      <RecorderStageView
        stage={stage}
        recorder={recorder}
        recordingMember={recordingMember}
        meterColour={you && memberColourOf(household, you)}
        actions={{
          onBackHome: backHome,
          onOpen: open,
          onGiveConsent: () => openConsent(meeting),
          onStart: start,
          onPause: pause,
          onResume: resume,
          onStop: stop,
          onCaptureChecked: captureChecked,
          onRetryUpload: uploadKept,
          onDiscardAsked: () => setStage(stageAfterDiscardAsked),
          onHeldDiscardAsked: heldDiscardAsked,
          onKeep: () => setStage(stageAfterSafeAnswer),
          onDiscardConfirmed: discardConfirmed,
          onHeldDiscardConfirmed: heldDiscardConfirmed,
          onLeaveDuringUploadConfirmed: goHome,
        }}
      />
    </>
  );
};
