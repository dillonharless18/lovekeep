import { ok } from "@lovekeep/shared";
import { act, fireEvent, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { initI18n } from "../i18n";
import { makeFakeSignIn } from "../sign-in/fake-sign-in";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { press, secondsPass } from "../test-support/on-screen";
import { agreeToRecordingFromHome, oneRecorderPerScreen, startRecording, STOP } from "../test-support/recording";
import { makeFakeRecordersOnOnePhone, type FakeAudioRecorder, type FakeRecorderOptions } from "./fake-audio-recorder";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});

const START = "Start recording";
const STILL_STARTING =
  "Your phone is still getting the microphone ready. If this message stays, close Lovekeep and open it again.";
const STILL_STOPPING = "Your phone is still finishing your last recording. You can start once it's done.";
const UPLOADED = "Meeting status: uploaded. Lovekeep has your recording.";

const UPLOADING = "Uploading your recording…";
const UNREACHABLE = "We couldn't reach Lovekeep. Please try again.";
const OVER = "The recording is gone, and this meeting is over. Start a new one from home.";

const alexIsReadyToRecord = async (firstScreensRecorder: FakeRecorderOptions = {}) => {
  const couple = await bothJoined();
  const { api, clock } = couple;
  const { older, newer, newest } = makeFakeRecordersOnOnePhone(firstScreensRecorder);
  const recordingUploader = makeFakeRecordingUploader(api.receiveUpload);
  await alexsPhone(couple, {
    signInWith: { apple: makeFakeSignIn("apple", { outcomes: [ok({ identityToken: "Alex" })] }) },
    recordingUploader,
    useAudioRecorder: oneRecorderPerScreen(older, newer, newest),
  });
  await agreeToRecordingFromHome();
  await screen.findByRole("button", { name: START });
  const openASecondRecordScreen = async () => {
    const meeting = api.meetingInProgress("Alex");
    if (!meeting) throw new Error("Alex started a Meeting");
    await act(async () => router.push({ pathname: "/record", params: { meeting: meeting.id } }));
    await screen.findByRole("button", { name: START });
  };
  return { api, clock, firstScreen: older, secondScreen: newer, recordingUploader, openASecondRecordScreen };
};

const leaveTheScreen = () => act(async () => router.back());

const waitsWithNoStart = async (why: string) => {
  expect(await screen.findByText(why)).toBeOnTheScreen();
  await act(async () => {});
  expect(screen.queryByRole("button", { name: START })).not.toBeOnTheScreen();
};

const lovekeepGetsTheWholeRecordingOf = async (recorder: FakeAudioRecorder) => {
  await startRecording();
  expect(recorder.capturing()).toBe(true);
  await press(STOP);
  expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
};

describe("a recorder still stopping when its Record screen has gone", () => {
  it("holds back the next Meeting's recording until it has stopped, when you left while recording", async () => {
    const { firstScreen, secondScreen } = await alexIsReadyToRecord();
    await startRecording();
    const firstStops = firstScreen.holdStop();
    await leaveTheScreen();
    await agreeToRecordingFromHome();

    await waitsWithNoStart(STILL_STOPPING);
    await act(async () => firstStops());

    await lovekeepGetsTheWholeRecordingOf(secondScreen);
  });

  it("holds back the next Meeting's recording until it has cleaned up, when you left while stopping and the stop fails", async () => {
    const { firstScreen, secondScreen } = await alexIsReadyToRecord({ failToStop: true });
    await startRecording();
    const firstStops = firstScreen.holdStop();
    const firstCleansUp = firstScreen.holdClear();
    await press(STOP);
    await leaveTheScreen();
    await press("Record the meeting");

    await waitsWithNoStart(STILL_STOPPING);
    await act(async () => firstStops());
    await waitsWithNoStart(STILL_STOPPING);
    await act(async () => firstCleansUp());
    expect(await screen.findByText("This meeting is already over. Start a new one from home.")).toBeOnTheScreen();

    await press("Back to home");
    expect(secondScreen.isRecording()).toBe(false);
    expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
  });

  it("still sends the recording you stopped, and says so instead of offering Start, when you left while stopping", async () => {
    const { firstScreen, recordingUploader } = await alexIsReadyToRecord();
    await startRecording();
    const firstStops = firstScreen.holdStop();
    const uploadGoesOn = recordingUploader.holdPuts();
    await press(STOP);
    await leaveTheScreen();
    await press("Record the meeting");

    await waitsWithNoStart(STILL_STOPPING);
    await act(async () => firstStops());
    await waitsWithNoStart(UPLOADING);
    await act(async () => uploadGoesOn());

    expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  });
});

describe("two Record screens open for one Meeting", () => {
  it("waits, on the one below, for the recorder start you swiped away from, then records", async () => {
    const { firstScreen, secondScreen, openASecondRecordScreen } = await alexIsReadyToRecord();
    await openASecondRecordScreen();
    const secondStarts = secondScreen.holdStart();
    await press(START);
    await waitFor(() => expect(secondScreen.isStarting()).toBe(true));
    await leaveTheScreen();

    await press(START);

    expect(await screen.findByText(STILL_STARTING)).toBeOnTheScreen();
    expect(firstScreen.isStarting() || firstScreen.isRecording()).toBe(false);
    await act(async () => secondStarts());
    expect(await screen.findByRole("button", { name: STOP })).toBeOnTheScreen();
    expect(firstScreen.capturing()).toBe(true);
    await press(STOP);
    expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  });

  it("records nothing on the one below when you go home while it waits", async () => {
    const { firstScreen, secondScreen, openASecondRecordScreen } = await alexIsReadyToRecord();
    await openASecondRecordScreen();
    const secondStarts = secondScreen.holdStart();
    await press(START);
    await waitFor(() => expect(secondScreen.isStarting()).toBe(true));
    await leaveTheScreen();
    await press(START);
    await screen.findByText(STILL_STARTING);

    await press("Back to home");
    await act(async () => secondStarts());

    expect(await screen.findByRole("button", { name: "Record the meeting" })).toBeOnTheScreen();
    expect([firstScreen, secondScreen].some((recorder) => recorder.isRecording())).toBe(false);
  });

  it("says a recording is uploading, on the one below, when the recorder you left was stopping", async () => {
    const { secondScreen, recordingUploader, openASecondRecordScreen } = await alexIsReadyToRecord();
    await openASecondRecordScreen();
    await startRecording();
    const secondStops = secondScreen.holdStop();
    const uploadGoesOn = recordingUploader.holdPuts();
    await press(STOP);
    await leaveTheScreen();
    await press(START);
    await screen.findByText(STILL_STOPPING);

    await act(async () => secondStops());

    expect(await screen.findByText(UPLOADING)).toBeOnTheScreen();
    await act(async () => uploadGoesOn());
    expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  });

  const startWaitsForAnUpload = async () => {
    const phone = await alexIsReadyToRecord();
    await phone.openASecondRecordScreen();
    await startRecording();
    const uploadGoesOn = phone.recordingUploader.holdPuts();
    await press(STOP);
    await leaveTheScreen();
    await press(START);
    await screen.findByText(UPLOADING);
    return { ...phone, uploadGoesOn: () => act(async () => uploadGoesOn()) };
  };

  it("says a recording is uploading, not that the microphone is getting ready, after you left a Start that waits for it", async () => {
    const { uploadGoesOn } = await startWaitsForAnUpload();
    await press("Back to home");
    await press("Record the meeting");

    await waitsWithNoStart(UPLOADING);
    expect(screen.queryByText(STILL_STARTING)).not.toBeOnTheScreen();
    await uploadGoesOn();

    expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  });

  const signOutDuringTheUpload = async (clock: { readonly advance: (ms: number) => void }) => {
    await press("Sign out");
    clock.advance(1000);
    await press("Sign out");
    await screen.findByRole("button", { name: "Get started" });
  };

  it("lets go of a Start waiting for an upload that never ends when you sign out, so you can record once you're back", async () => {
    const { clock } = await startWaitsForAnUpload();
    await press("Back to home");
    await press("Your data");
    await signOutDuringTheUpload(clock);

    await press("Get started");
    await press("Sign in with Apple");
    await press("Record the meeting");

    expect(await screen.findByRole("button", { name: START })).toBeEnabled();
  });

  it("records nothing after you sign out over a Record screen whose Start still waits", async () => {
    const { clock, firstScreen, uploadGoesOn } = await startWaitsForAnUpload();
    const starts = jest.spyOn(firstScreen, "start");
    await act(async () => router.push("/your-data"));

    await signOutDuringTheUpload(clock);
    await uploadGoesOn();

    expect(starts).not.toHaveBeenCalled();
  });
});

describe("Lovekeep slow to answer Start", () => {
  it("offers no other Start while an earlier one's upload slot is still being asked for, so a discard ends the Meeting", async () => {
    const { api, clock } = await alexIsReadyToRecord();
    const lovekeepAnswers = api.holdReplies("requestUploadSlot");
    await press(START);
    await press("Back to home");
    await press("Record the meeting");

    await waitsWithNoStart(STILL_STARTING);
    await act(async () => lovekeepAnswers());

    await startRecording();
    await press("Discard the recording");
    clock.advance(1000);
    await press("Discard it");
    expect(await screen.findByText(OVER)).toBeOnTheScreen();
  });

  describe("and never answering", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it.each(["getMeeting", "requestUploadSlot"] as const)("gives up on %s after 10 seconds and lets you try again", async (call) => {
      const { api } = await alexIsReadyToRecord();
      api.holdReplies(call);
      await press(START);

      await secondsPass(9);
      expect(screen.queryByText(UNREACHABLE)).not.toBeOnTheScreen();
      await secondsPass(1);

      expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
      expect(screen.getByRole("button", { name: call === "getMeeting" ? "Try again" : START })).toBeEnabled();
    });

    it("offers Start again 10 seconds after you left a Start whose upload slot never came", async () => {
      const { api } = await alexIsReadyToRecord();
      api.holdReplies("requestUploadSlot");
      await press(START);
      await press("Back to home");
      await press("Record the meeting");
      await waitsWithNoStart(STILL_STARTING);

      await secondsPass(10);

      expect(await screen.findByRole("button", { name: START })).toBeEnabled();
    });
  });
});

describe("a button pressed twice before the screen redraws", () => {
  const pressTwice = async (name: string) => {
    const button = await screen.findByRole("button", { name });
    await act(async () => {
      void fireEvent.press(button);
      void fireEvent.press(button);
    });
  };

  it("starts one recording, and keeps it when Stop is pressed twice too", async () => {
    const { firstScreen } = await alexIsReadyToRecord();

    await pressTwice(START);
    await screen.findByRole("button", { name: STOP });
    await act(async () => {});
    expect(firstScreen.capturing()).toBe(true);
    await pressTwice(STOP);

    expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  });

  it("says the Meeting is over when Discard it is pressed twice while recording", async () => {
    const { clock, firstScreen } = await alexIsReadyToRecord();
    await startRecording();
    const stops = firstScreen.holdStop();
    await press("Discard the recording");
    clock.advance(1000);

    await pressTwice("Discard it");
    await act(async () => stops());

    expect(await screen.findByText(OVER)).toBeOnTheScreen();
  });

  it("waits for Lovekeep's answer when Discard it is pressed twice after a failed upload", async () => {
    const { api, clock, recordingUploader } = await alexIsReadyToRecord();
    await startRecording();
    recordingUploader.setReachable(false);
    await press(STOP);
    await press("Discard the recording");
    clock.advance(1000);
    const lovekeepAnswers = api.holdReplies("discardRecording");

    await pressTwice("Discard it");

    expect(await screen.findByText("The recording is gone from this phone.")).toBeOnTheScreen();
    await act(async () => lovekeepAnswers());
    expect(await screen.findByText(OVER)).toBeOnTheScreen();
  });
});
