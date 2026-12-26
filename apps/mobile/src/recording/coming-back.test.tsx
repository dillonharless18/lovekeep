import { screen } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { agreeToRecordingFromHome, startRecording, STOP } from "../test-support/recording";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";

beforeAll(async () => {
  await initI18n("en");
});

const alexReadyToRecord = async () => {
  const couple = await bothJoined();
  const { api } = couple;
  const audioRecorder = makeFakeAudioRecorder();
  const { backToKin } = await alexsPhone(couple, { audioRecorder });
  await agreeToRecordingFromHome();
  await screen.findByRole("button", { name: "Start recording" });
  const uploadElsewhere = () => {
    const meeting = api.meetingInProgress("Alex");
    if (!meeting) throw new Error("Alex started a Meeting");
    api.uploadMeeting("Alex", meeting.id);
  };
  return { api, alex: couple.alex, audioRecorder, backToKin, uploadElsewhere };
};

it("stops offering Start on coming back once the Meeting is already recorded", async () => {
  const { backToKin, uploadElsewhere } = await alexReadyToRecord();

  uploadElsewhere();
  await backToKin();

  expect(await screen.findByText("Meeting status: uploaded. Kin has your recording.")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
});

it("still offers Start on coming back when Kin can't be reached", async () => {
  const { api, backToKin } = await alexReadyToRecord();

  api.setUnreachable(true);
  await backToKin();

  expect(screen.getByRole("button", { name: "Start recording" })).toBeOnTheScreen();
});

it("asks Kin nothing about the Meeting on coming back while recording, so a lost session can't end the recording", async () => {
  const { api, alex, audioRecorder, backToKin } = await alexReadyToRecord();
  await startRecording();

  api.endSession(alex);
  await backToKin();

  expect(screen.getByRole("button", { name: STOP })).toBeOnTheScreen();
  expect(audioRecorder.isRecording()).toBe(true);
});
