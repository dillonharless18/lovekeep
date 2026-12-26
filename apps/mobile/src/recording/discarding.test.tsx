import { MAX_AUDIO_BYTES } from "@kin/shared";
import { act, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { agreeToRecordingFromHome, STOP } from "../test-support/recording";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";
import { makeFakeRecordingNotesStore } from "./fake-recording-notes-store";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});

const OVER = "The recording is gone, and this meeting is over. Start a new one from home.";
const ENDS_ONCE_ONLINE = "The recording is gone. Kin will end the meeting once this phone is back online.";
const STILL_OPEN =
  "The recording is gone from this phone, but the meeting is still open. You can end it from home in about 15 minutes.";

const alexRecording = async (recorder: Parameters<typeof makeFakeAudioRecorder>[0] = {}, { holdSaves = false } = {}) => {
  const couple = await bothJoined();
  const { api, alex, sam, clock } = couple;
  const audioRecorder = makeFakeAudioRecorder(recorder);
  const recordingUploader = makeFakeRecordingUploader(api.receiveUpload);
  const recordingNotesStore = makeFakeRecordingNotesStore();
  const { backToKin } = await alexsPhone(couple, {
    audioRecorder,
    recordingUploader,
    recordingNotesStore,
  });
  await agreeToRecordingFromHome();
  const releaseSaves = holdSaves ? recordingNotesStore.holdSaves() : () => {};
  await press("Start recording");
  await waitFor(() => expect(audioRecorder.isRecording()).toBe(true));
  const meeting = api.meetingInProgress("Alex");
  if (!meeting) throw new Error("Alex started a Meeting");
  const statusNow = async () => {
    const loaded = await api.getMeeting(alex, meeting.id);
    return loaded.ok && loaded.value.status;
  };
  const confirm = async (name: string) => {
    clock.advance(1000);
    await press(name);
  };
  const holdAfterFailedUpload = async () => {
    recordingUploader.setReachable(false);
    await press(STOP);
    await screen.findByRole("button", { name: "Try the upload again" });
  };
  return { api, meeting, alex, sam, releaseSaves, audioRecorder, recordingUploader, backToKin, statusNow, confirm, holdAfterFailedUpload };
};

it("ends the Meeting when a recording is discarded, says so with Home and no Start, and lets the partner start another", async () => {
  const { api, sam, audioRecorder, statusNow, confirm } = await alexRecording();

  await press("Discard the recording");
  await confirm("Discard it");

  expect(await screen.findByText(OVER)).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  expect(await statusNow()).toBe("ended");
  expect(await api.startMeeting(sam)).toMatchObject({ ok: true, value: { status: "in-progress" } });
});

it("ends the Meeting when the Record screen goes while recording", async () => {
  const { statusNow } = await alexRecording();

  await act(() => router.back());

  expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
});

it("stops the recorder, keeps no recording and ends the Meeting when the screen goes while the phone still saves its note", async () => {
  const { audioRecorder, releaseSaves, statusNow } = await alexRecording({}, { holdSaves: true });

  await act(() => router.back());
  await act(async () => releaseSaves());

  expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
  expect(audioRecorder.isRecording()).toBe(false);
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  expect(await statusNow()).toBe("ended");
});

it.each(["while recording", "after a failed upload"])("says the Meeting is still open when Kin refuses a discard %s", async (when) => {
  const { api, alex, meeting, audioRecorder, statusNow, confirm, holdAfterFailedUpload } = await alexRecording();
  if (when === "after a failed upload") await holdAfterFailedUpload();
  await api.requestUploadSlot(alex, meeting.id);

  await press("Discard the recording");
  await confirm("Discard it");

  expect(await screen.findByText(STILL_OPEN)).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  expect(await statusNow()).toBe("in-progress");
});

it("ends the Meeting, and says so, when the recording is too large to send", async () => {
  const { statusNow } = await alexRecording({ sizeBytes: MAX_AUDIO_BYTES + 1 });

  await press(STOP);

  expect(
    await screen.findByText("This recording is too long for Kin to take, so it's been removed and this meeting is over."),
  ).toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
});

it.each([
  { what: "nothing was recorded", recorder: { sizeBytes: 0 } },
  { what: "the recorder failed", recorder: { failToStop: true } },
])("keeps the Meeting going when $what, though Home loads since", async ({ recorder }) => {
  const { statusNow } = await alexRecording(recorder);
  await press(STOP);
  await screen.findByRole("button", { name: "Start recording" });

  await press("Back to home");

  expect(await screen.findByRole("button", { name: "Record the meeting" })).toBeOnTheScreen();
  expect(await statusNow()).toBe("in-progress");
});

it("ends the Meeting before Home shows when a held recording is discarded by going home", async () => {
  const { statusNow, confirm, holdAfterFailedUpload } = await alexRecording();
  await holdAfterFailedUpload();

  await press("Back to home");
  await confirm("Discard it");

  expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Record the meeting" })).not.toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
});

it("ends the Meeting, and Home says so, once an upload left behind can't get through", async () => {
  const { recordingUploader, statusNow, confirm } = await alexRecording();
  recordingUploader.setReachable(false);
  const release = recordingUploader.holdPuts();
  await press(STOP);
  await press("Back to home");
  await confirm("Go home");
  expect(await screen.findByRole("button", { name: "Record the meeting" })).toBeOnTheScreen();

  await act(async () => release());

  expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
});

it("takes the recording off the phone with Kin out of reach, and ends the Meeting on coming back to Home once it isn't", async () => {
  const { api, audioRecorder, backToKin, statusNow, confirm } = await alexRecording();
  api.setUnreachable(true);
  await press("Discard the recording");
  await confirm("Discard it");
  expect(await screen.findByText(ENDS_ONCE_ONLINE)).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  await press("Back to home");
  api.setUnreachable(false);
  expect(await statusNow()).toBe("in-progress");

  await backToKin();

  expect(await statusNow()).toBe("ended");
  expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
});

it("says the recording wasn't discarded when Kin had taken it but its answer never came", async () => {
  const { api, meeting, statusNow, confirm } = await alexRecording();
  api.setUnreachable(new Set(["confirmUpload"]));
  await press(STOP);
  await screen.findByRole("button", { name: "Try the upload again" });
  api.uploadMeeting("Alex", meeting.id);
  await press("Discard the recording");
  await confirm("Discard it");

  expect(await screen.findByText("Kin already had this recording, so it wasn't discarded.")).toBeOnTheScreen();
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  expect(await statusNow()).toBe("uploaded");
});
