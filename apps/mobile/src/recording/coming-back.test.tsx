import { UPLOAD_SLOT_LIFETIME_MS } from "@lovekeep/shared";
import { screen } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { agreeToRecordingFromHome, startRecording, STOP } from "../test-support/recording";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});

const UPLOADED = "Meeting status: uploaded. Lovekeep has your recording.";

const alexReadyToRecord = async () => {
  const couple = await bothJoined();
  const { api, alex, sam, clock } = couple;
  const audioRecorder = makeFakeAudioRecorder();
  const recordingUploader = makeFakeRecordingUploader(api.receiveUpload);
  const { backToLovekeep } = await alexsPhone(couple, { audioRecorder, recordingUploader });
  await agreeToRecordingFromHome();
  await screen.findByRole("button", { name: "Start recording" });
  const meeting = api.meetingInProgress("Alex");
  if (!meeting) throw new Error("Alex started a Meeting");
  const uploadElsewhere = () => api.uploadMeeting("Alex", meeting.id);
  const samEndsIt = async () => {
    const ended = await api.endMeeting(sam, meeting.id);
    if (!ended.ok) throw new Error(ended.error);
  };
  const statusNow = async () => {
    const loaded = await api.getMeeting(alex, meeting.id);
    return loaded.ok ? loaded.value.status : loaded.error;
  };
  return { api, alex, clock, audioRecorder, recordingUploader, backToLovekeep, uploadElsewhere, samEndsIt, statusNow };
};

it("stops offering Start on coming back once the Meeting is already recorded", async () => {
  const { backToLovekeep, uploadElsewhere } = await alexReadyToRecord();

  uploadElsewhere();
  await backToLovekeep();

  expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
});

it("says the Meeting is over, with no Start, on coming back after the partner ended it", async () => {
  const { backToLovekeep, samEndsIt } = await alexReadyToRecord();

  await samEndsIt();
  await backToLovekeep();

  expect(await screen.findByText("This meeting is already over. Start a new one from home.")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
  await press("Back to home");
  expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
});

it("keeps recording on coming back after the partner ended the Meeting, and Lovekeep takes the recording", async () => {
  const { clock, audioRecorder, backToLovekeep, samEndsIt, statusNow } = await alexReadyToRecord();
  await startRecording();
  clock.advance(UPLOAD_SLOT_LIFETIME_MS);

  await samEndsIt();
  await backToLovekeep();

  expect(audioRecorder.isRecording()).toBe(true);
  expect(await statusNow()).toBe("ended");
  await press(STOP);
  expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  expect(await statusNow()).toBe("uploaded");
});

it("keeps a recording it couldn't upload on coming back after the partner ended the Meeting, and Lovekeep takes it on another try", async () => {
  const { clock, recordingUploader, backToLovekeep, samEndsIt, statusNow } = await alexReadyToRecord();
  recordingUploader.setReachable(false);
  await startRecording();
  await press(STOP);
  await screen.findByRole("button", { name: "Try the upload again" });
  clock.advance(UPLOAD_SLOT_LIFETIME_MS);

  await samEndsIt();
  await backToLovekeep();
  recordingUploader.setReachable(true);
  expect(await statusNow()).toBe("ended");
  await press("Try the upload again");

  expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  expect(await statusNow()).toBe("uploaded");
});

it("still offers Start on coming back when Lovekeep can't be reached", async () => {
  const { api, backToLovekeep } = await alexReadyToRecord();

  api.setUnreachable(true);
  await backToLovekeep();

  expect(screen.getByRole("button", { name: "Start recording" })).toBeOnTheScreen();
});

it("asks Lovekeep nothing about the Meeting on coming back while recording, so a lost session can't end the recording", async () => {
  const { api, alex, audioRecorder, backToLovekeep } = await alexReadyToRecord();
  await startRecording();

  api.endSession(alex);
  await backToLovekeep();

  expect(screen.getByRole("button", { name: STOP })).toBeOnTheScreen();
  expect(audioRecorder.isRecording()).toBe(true);
});
