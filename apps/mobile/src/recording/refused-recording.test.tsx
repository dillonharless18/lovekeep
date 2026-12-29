import { err, PhoneId, UPLOAD_SLOT_LIFETIME_MS, type MeetingErrors } from "@lovekeep/shared";
import { act, screen, waitFor, within } from "@testing-library/react-native";
import type { LovekeepApi } from "../api/ports";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { answersIn, aSecondPassesOn, press } from "../test-support/on-screen";
import { agreeToRecordingFromHome, startRecording, STOP } from "../test-support/recording";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";
import { makeFakeRecordingNotesStore } from "./fake-recording-notes-store";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});

const TRY_AGAIN = "Try the upload again";
const DISCARD = "Discard the recording";
const KEPT = /^A recording on this phone hasn't reached Lovekeep yet\./;
const ON_YOUR_OTHER_PHONE = "This meeting is being recorded on another of your devices, so Lovekeep can't take a recording from this one.";

const alexRecording = async () => {
  const couple = await bothJoined();
  const { api, alex, clock } = couple;
  const audioRecorder = makeFakeAudioRecorder();
  const recordingNotesStore = makeFakeRecordingNotesStore();
  const recordingUploader = makeFakeRecordingUploader(api.receiveUpload);
  const phone = api.onPhone(PhoneId.parse("11111111-2222-4333-8444-555555555555"));
  let answersFrom: LovekeepApi = api;
  let slotRefusedWith: MeetingErrors["requestUploadSlot"] | undefined;
  const now: LovekeepApi = {
    ...api,
    getMeeting: (...asked) => answersFrom.getMeeting(...asked),
    getAgenda: (...asked) => answersFrom.getAgenda(...asked),
    endMeeting: (...asked) => answersFrom.endMeeting(...asked),
    confirmUpload: (...asked) => answersFrom.confirmUpload(...asked),
    discardRecording: (...asked) => answersFrom.discardRecording(...asked),
    requestUploadSlot: async (...asked) => (slotRefusedWith ? err(slotRefusedWith) : answersFrom.requestUploadSlot(...asked)),
  };
  await alexsPhone(couple, { api: now, audioRecorder, recordingUploader, recordingNotesStore });
  await agreeToRecordingFromHome();
  await startRecording();
  const meeting = api.meetingInProgress("Alex");
  if (!meeting) throw new Error("Alex started a Meeting");
  return {
    api,
    audioRecorder,
    notesStored: recordingNotesStore.stored,
    tabletHoldsTheMeeting: () => {
      answersFrom = phone;
    },
    tabletUploads: () => api.uploadMeeting("Alex", meeting.id),
    refuseSlotsWith: (error: MeetingErrors["requestUploadSlot"]) => {
      slotRefusedWith = error;
    },
    slotRunsOut: () => clock.advance(UPLOAD_SLOT_LIFETIME_MS),
    statusNow: async () => {
      const loaded = await api.getMeeting(alex, meeting.id);
      return loaded.ok ? loaded.value.status : loaded.error;
    },
    confirm: async (name: string) => {
      aSecondPassesOn(clock);
      await press(name);
    },
  };
};

const refusedForTheTablet = async () => {
  const phone = await alexRecording();
  phone.tabletHoldsTheMeeting();
  await press(STOP);
  await screen.findByText(ON_YOUR_OTHER_PHONE);
  return phone;
};

it("keeps a recording refused because your tablet holds the Meeting, and discards it only once that Meeting is over", async () => {
  const { audioRecorder, notesStored, slotRunsOut, statusNow, confirm } = await refusedForTheTablet();
  expect(screen.getByRole("button", { name: TRY_AGAIN })).toBeOnTheScreen();

  await press(DISCARD);
  expect(
    await screen.findByText("This meeting is still going, so this recording can't be discarded yet. End the meeting from home first."),
  ).toBeOnTheScreen();
  expect(screen.queryByTestId("discard-held-recording")).not.toBeOnTheScreen();

  await press("Back to home");
  expect(await screen.findByText(KEPT)).toBeOnTheScreen();
  slotRunsOut();
  await press("End this meeting");
  await confirm("End it");
  await waitFor(async () => expect(await statusNow()).toBe("ended"));
  await press("Send or discard the recording");
  await press(DISCARD);
  const question = within(await screen.findByTestId("discard-held-recording"));
  expect(question.getByText("Discard this recording? You can't get it back.")).toBeOnTheScreen();
  expect(answersIn(question)).toEqual(["Keep it", "Discard it"]);
  expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);

  await confirm("Discard it");

  expect(await screen.findByText("The recording is gone from this phone.")).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  expect(notesStored()).toEqual([]);
});

it("keeps a recording refused for the tablet after you've gone home, and says why once you open it", async () => {
  const { api, audioRecorder, tabletHoldsTheMeeting, confirm } = await alexRecording();
  tabletHoldsTheMeeting();
  const slotAnswered = api.holdNextRequest("requestUploadSlot");
  await press(STOP);
  await press("Back to home");
  await confirm("Go home");

  await act(async () => slotAnswered());

  expect(await screen.findByText(KEPT)).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
  await press("Send or discard the recording");
  expect(await screen.findByText(ON_YOUR_OTHER_PHONE)).toBeOnTheScreen();
});

it("discards nothing while it can't tell whether the tablet's Meeting is over", async () => {
  const { api, audioRecorder } = await refusedForTheTablet();
  api.setUnreachable(true);

  await press(DISCARD);

  expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
});

it("removes the refused recording on the next try once the tablet's was accepted", async () => {
  const { audioRecorder, tabletUploads } = await refusedForTheTablet();
  tabletUploads();

  await press(TRY_AGAIN);

  expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
});

it.each([
  ["not-recording-member", "This meeting is being recorded on your partner's phone, so Lovekeep can't take a recording from this one."],
  ["consent-missing", "Lovekeep records only once you've both agreed."],
  ["too-many-meetings-today", "Lovekeep takes up to 5 meetings a day. Try again tomorrow."],
  ["meeting-not-found", "Lovekeep can't find the meeting this recording is of."],
  ["upload-slot-changed", "Lovekeep couldn't take a recording just now. Please try again."],
  ["recording-discarded", "This meeting ended when its recording was discarded, so Lovekeep can't take this one."],
] as const)("keeps a recording refused as %s, says why, and offers it again from home", async (error, words) => {
  const { audioRecorder, refuseSlotsWith } = await alexRecording();
  refuseSlotsWith(error);
  await press(STOP);
  expect(await screen.findByText(words)).toBeOnTheScreen();

  await press("Back to home");

  expect(await screen.findByText(KEPT)).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
  await press("Send or discard the recording");
  expect(await screen.findByText(words)).toBeOnTheScreen();
});
