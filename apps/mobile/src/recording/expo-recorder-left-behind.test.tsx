import { act, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { startRecordingFromHome, STOP } from "../test-support/recording";
import { useExpoAudioRecorder } from "./expo-audio-recorder";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";
import type * as InMemoryExpoRecordingModules from "./in-memory-expo-recording-modules";

// Module mocks: expo-audio and expo-file-system are native and can't run under
// Jest. The stand-ins keep state, and the tests assert on that state.
jest.mock("expo-audio", () => jest.requireActual("./in-memory-expo-recording-modules").audio);
jest.mock("expo-file-system", () => jest.requireActual("./in-memory-expo-recording-modules").fileSystem);

const { standIn } = jest.requireActual<typeof InMemoryExpoRecordingModules>("./in-memory-expo-recording-modules");

beforeAll(async () => {
  await initI18n("en");
});

beforeEach(() => {
  standIn.reset();
});

it("sends Lovekeep the recording when you leave while expo-audio is stopping", async () => {
  const couple = await bothJoined();
  standIn.recordBytes(48_000);
  await alexsPhone(couple, {
    recordingUploader: makeFakeRecordingUploader(couple.api.receiveUpload),
    useAudioRecorder: useExpoAudioRecorder,
  });
  await startRecordingFromHome();
  const stops = standIn.holdStops();
  await press(STOP);
  await act(async () => router.back());
  await press("Record the meeting");

  await act(async () => stops());

  expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
});
