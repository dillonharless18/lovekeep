import { act, screen, waitFor } from "@testing-library/react-native";
import { useState } from "react";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { agreeToRecordingFromHome, startRecording, STOP } from "../test-support/recording";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});

const STILL_STARTING =
  "Your phone is still getting the microphone ready. If this message stays, close Lovekeep and open it again.";

const alexLeavesWhileTheRecorderStarts = async (first: Parameters<typeof makeFakeAudioRecorder>[0]) => {
  const couple = await bothJoined();
  const { api } = couple;
  const leftBehind = makeFakeAudioRecorder(first);
  const next = makeFakeAudioRecorder();
  const recorderPerScreen = [leftBehind, next];
  await alexsPhone(couple, {
    recordingUploader: makeFakeRecordingUploader(api.receiveUpload),
    useAudioRecorder: () => {
      const [recorder] = useState(() => recorderPerScreen.shift());
      if (!recorder) throw new Error("Only two Record screens were expected");
      return recorder;
    },
  });
  await agreeToRecordingFromHome();
  const releaseStart = leftBehind.holdStart();
  await press("Start recording");
  await waitFor(() => expect(leftBehind.isStarting()).toBe(true));
  await press("Back to home");
  await press("Record the meeting");
  return { api, leftBehind, next, firstStartEnds: () => act(async () => releaseStart()) };
};

it.each([
  { how: "succeeds", first: {} },
  { how: "fails", first: { refuse: "unavailable" } },
] as const)("offers no Start until a start left behind ends, then Lovekeep gets the new recording, when it $how", async ({ first }) => {
  const { api, leftBehind, next, firstStartEnds } = await alexLeavesWhileTheRecorderStarts(first);

  expect(await screen.findByText(STILL_STARTING)).toBeOnTheScreen();
  await act(async () => {});
  expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
  await firstStartEnds();

  await startRecording();
  expect(leftBehind.isRecording()).toBe(false);
  expect(next.isRecording()).toBe(true);
  await press(STOP);
  expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  expect(api.meetingInProgress("Alex")).toBeUndefined();
});

it("lets you go home while a start left behind doesn't end", async () => {
  const { firstStartEnds } = await alexLeavesWhileTheRecorderStarts({});
  await screen.findByText(STILL_STARTING);

  await press("Back to home");

  expect(await screen.findByRole("button", { name: "Record the meeting" })).toBeOnTheScreen();
  await firstStartEnds();
});
