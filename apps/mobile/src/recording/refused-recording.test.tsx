import { err, MAX_AUDIO_BYTES, PhoneId, UPLOAD_SLOT_LIFETIME_MS, type MeetingErrors } from "@lovekeep/shared";
import { act, screen, waitFor, within } from "@testing-library/react-native";
import type { LovekeepApi } from "../api/ports";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { answersIn, aSecondPassesOn, press } from "../test-support/on-screen";
import { agreeToRecordingFromHome, startRecording, STOP } from "../test-support/recording";
import { makeFakeAudioRecorder, type FakeRecorderOptions } from "./fake-audio-recorder";
import { makeFakeRecordingNotesStore } from "./fake-recording-notes-store";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});

const TRY_AGAIN = "Try the upload again";
const DISCARD = "Discard the recording";
const KEPT = /^A recording on this phone hasn't reached Lovekeep yet\./;
const UNREACHABLE = "We couldn't reach Lovekeep. Please try again.";
const STILL_GOING = "This meeting is still going, so this recording can't be discarded yet. End the meeting from home first.";
const ON_YOUR_OTHER_PHONE = "Lovekeep takes this meeting's recording only from another of your devices, not from this one.";

const alexRecording = async (recorder: FakeRecorderOptions = {}) => {
  const couple = await bothJoined();
  const { api, alex, clock } = couple;
  const audioRecorder = makeFakeAudioRecorder(recorder);
  const recordingNotesStore = makeFakeRecordingNotesStore();
  const recordingUploader = makeFakeRecordingUploader(api.receiveUpload);
  const phone = api.onPhone(PhoneId.parse("11111111-2222-4333-8444-555555555555"));
  let answersFrom: LovekeepApi = api;
  let lookAnswers = Promise.resolve();
  let slotRefusedWith: MeetingErrors["requestUploadSlot"] | undefined;
  const now: LovekeepApi = {
    ...api,
    getMeeting: async (...asked) => {
      const answer = await answersFrom.getMeeting(...asked);
      await lookAnswers;
      return answer;
    },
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
    holdLookAnswers: () => {
      let release = () => {};
      lookAnswers = new Promise((answered) => (release = answered));
      return release;
    },
    tabletHoldsTheMeeting: () => {
      answersFrom = phone;
    },
    tabletEndsTheMeeting: () => {
      clock.advance(UPLOAD_SLOT_LIFETIME_MS);
      return api.endMeeting(alex, meeting.id);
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
  expect(await screen.findByText(STILL_GOING)).toBeOnTheScreen();
  expect(screen.queryByTestId("discard-held-recording")).not.toBeOnTheScreen();

  await press("Back to home");
  expect(await screen.findByText(KEPT)).toBeOnTheScreen();
  slotRunsOut();
  await press("End this meeting");
  await confirm("End it");
  await waitFor(async () => expect(await statusNow()).toBe("ended"));
  await press("Open the recording");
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
  await press("Open the recording");
  expect(await screen.findByText(ON_YOUR_OTHER_PHONE)).toBeOnTheScreen();
});

it("discards nothing while it can't tell whether the tablet's Meeting is over", async () => {
  const { api, audioRecorder } = await refusedForTheTablet();
  api.setUnreachable(true);

  await press(DISCARD);

  expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
});

const expectNotDiscardedYet = async ({ audioRecorder, statusNow }: Awaited<ReturnType<typeof alexRecording>>) => {
  await press(DISCARD);
  expect(await screen.findByText(STILL_GOING)).toBeOnTheScreen();
  expect(screen.queryByTestId("discard-held-recording")).not.toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
  expect(await statusNow()).toBe("in-progress");
};

it("still knows the tablet holds the Meeting after another try couldn't reach Lovekeep", async () => {
  const phone = await refusedForTheTablet();
  phone.api.setUnreachable(true);
  await press(TRY_AGAIN);
  await screen.findByText(UNREACHABLE);

  await press(DISCARD);
  await waitFor(() => expect(screen.getAllByText(UNREACHABLE)).toHaveLength(2));
  expect(phone.audioRecorder.recordingsOnDevice()).toHaveLength(1);

  phone.api.setUnreachable(false);
  await expectNotDiscardedYet(phone);
});

it("finds out that the tablet holds the Meeting before discarding a recording whose first upload was offline", async () => {
  const phone = await alexRecording();
  phone.tabletHoldsTheMeeting();
  phone.api.setUnreachable(true);
  await press(STOP);
  await screen.findByText(UNREACHABLE);
  phone.api.setUnreachable(false);

  await expectNotDiscardedYet(phone);
});

it("takes no other press on the recording while Discard looks at the Meeting", async () => {
  const { api } = await refusedForTheTablet();
  const lookAnswered = api.holdReplies("getMeeting");

  await press(DISCARD);
  expect(await screen.findByRole("button", { name: DISCARD })).toBeDisabled();
  expect(screen.getByRole("button", { name: TRY_AGAIN })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Back to home" })).toBeEnabled();

  await act(async () => lookAnswered());
  expect(await screen.findByText(STILL_GOING)).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: DISCARD })).toBeEnabled();
  expect(screen.getByRole("button", { name: TRY_AGAIN })).toBeEnabled();
});

it("finds out that the tablet holds the Meeting before discarding a recording too large to send", async () => {
  const phone = await alexRecording({ sizeBytes: MAX_AUDIO_BYTES + 1 });
  phone.tabletHoldsTheMeeting();
  await press(STOP);
  await screen.findByText("This recording is too long for Lovekeep to take.");

  await expectNotDiscardedYet(phone);
});

it("removes the refused recording on the next try once the tablet's was accepted", async () => {
  const { audioRecorder, tabletUploads } = await refusedForTheTablet();
  tabletUploads();

  await press(TRY_AGAIN);

  expect(await screen.findByText("Lovekeep already has this meeting's recording, so the one on this phone has been removed.")).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
});

it.each([
  ["not-recording-member", "Lovekeep takes this meeting's recording only from your partner's phone, not from this one."],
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
  await press("Open the recording");
  expect(await screen.findByText(words)).toBeOnTheScreen();
});

it("says only that the recording is gone when it's discarded once the tablet's Meeting has ended", async () => {
  const { api, audioRecorder, statusNow, tabletHoldsTheMeeting, tabletEndsTheMeeting, confirm } = await alexRecording();
  tabletHoldsTheMeeting();
  api.setUnreachable(true);
  await press(STOP);
  await screen.findByText(UNREACHABLE);
  api.setUnreachable(false);
  await tabletEndsTheMeeting();
  expect(await statusNow()).toBe("ended");

  await press(DISCARD);
  await screen.findByTestId("discard-held-recording");
  await confirm("Discard it");

  await waitFor(() => expect(audioRecorder.recordingsOnDevice()).toEqual([]));
  await act(async () => {});
  expect(screen.getByText("The recording is gone from this phone.")).toBeOnTheScreen();
});

it("says Lovekeep has the tablet's recording when one too large to send is discarded", async () => {
  const { audioRecorder, tabletHoldsTheMeeting, tabletUploads, confirm } = await alexRecording({ sizeBytes: MAX_AUDIO_BYTES + 1 });
  tabletHoldsTheMeeting();
  await press(STOP);
  await screen.findByText("This recording is too long for Lovekeep to take.");
  tabletUploads();

  await press(DISCARD);
  await screen.findByTestId("discard-held-recording");
  await confirm("Discard it");

  expect(await screen.findByText("Lovekeep already has this meeting's recording. The one on this phone is gone.")).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
});

describe("once a look has found the tablet holding the Meeting", () => {
  const OPEN_IT = "Open the recording";

  const firstUploadFailedOffline = async () => {
    const phone = await alexRecording();
    phone.tabletHoldsTheMeeting();
    phone.api.setUnreachable(true);
    await press(STOP);
    await screen.findByText(UNREACHABLE);
    phone.api.setUnreachable(false);
    return phone;
  };

  const expectNothingAskedOffline = async ({ api, audioRecorder }: Awaited<ReturnType<typeof alexRecording>>) => {
    api.setUnreachable(true);
    await press(DISCARD);
    await waitFor(() => expect(screen.getAllByText(UNREACHABLE)).toHaveLength(2));
    expect(screen.queryByTestId("discard-held-recording")).not.toBeOnTheScreen();
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
  };

  it("discards nothing when Discard is pressed again offline", async () => {
    const phone = await firstUploadFailedOffline();
    await expectNotDiscardedYet(phone);

    await expectNothingAskedOffline(phone);
  });

  it("still discards nothing offline after going home and opening the recording again", async () => {
    const phone = await firstUploadFailedOffline();
    await expectNotDiscardedYet(phone);
    await press("Back to home");
    await press(OPEN_IT);

    await expectNothingAskedOffline(phone);
  });

  it.each(["before the recording is opened again", "after it is opened again"])("remembers an answer that comes %s", async (when) => {
    const phone = await firstUploadFailedOffline();
    const lookAnswered = phone.holdLookAnswers();
    await press(DISCARD);
    await press("Back to home");
    if (when === "before the recording is opened again") await act(async () => lookAnswered());
    await press(OPEN_IT);
    await screen.findByRole("button", { name: DISCARD });
    if (when === "after it is opened again") await act(async () => lookAnswered());

    await expectNothingAskedOffline(phone);
  });

  it("remembers an answer that comes while the upload is tried again", async () => {
    const phone = await firstUploadFailedOffline();
    const lookAnswered = phone.holdLookAnswers();
    await press(DISCARD);
    await press("Back to home");
    await press(OPEN_IT);
    phone.api.setUnreachable(true);
    const uploadAnswered = phone.api.holdReplies("requestUploadSlot");
    await press(TRY_AGAIN);
    await act(async () => lookAnswered());
    await act(async () => uploadAnswered());
    await screen.findByText(UNREACHABLE);

    await expectNothingAskedOffline(phone);
  });

  it("remembers it when Home was the one to find out", async () => {
    const phone = await firstUploadFailedOffline();
    await press("Back to home");
    await screen.findByText(/another of your devices|your other device/);
    await press(OPEN_IT);

    await expectNothingAskedOffline(phone);
  });

  it("doesn't bring a recording back when the answer comes after it was removed", async () => {
    const phone = await firstUploadFailedOffline();
    const lookAnswered = phone.holdLookAnswers();
    await press(DISCARD);
    await press("Back to home");
    phone.tabletUploads();
    await press(OPEN_IT);
    await press(TRY_AGAIN);
    await screen.findByText("Lovekeep already has this meeting's recording, so the one on this phone has been removed.");

    await act(async () => lookAnswered());
    await press("Back to home");

    expect(await screen.findByRole("header", { name: /^Welcome/ })).toBeOnTheScreen();
    expect(screen.queryByText(KEPT)).not.toBeOnTheScreen();
    expect(phone.audioRecorder.recordingsOnDevice()).toEqual([]);
  });
});
