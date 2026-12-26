import { err, MAX_AUDIO_BYTES, ok, UPLOAD_SLOT_LIFETIME_MS } from "@lovekeep/shared";
import { act, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { initI18n } from "../i18n";
import type { LovekeepApi } from "../api/ports";
import { makeFakeSignIn } from "../sign-in/fake-sign-in";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { agreeToRecordingFromHome, STOP } from "../test-support/recording";
import { renderAppWith } from "../test-support/render-app";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";
import { makeFakeRecordingNotesStore } from "./fake-recording-notes-store";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});

const OVER = "The recording is gone, and this meeting is over. Start a new one from home.";
const ENDS_ONCE_ONLINE = "The recording is gone. Once you're back online, open Home and Lovekeep will end the meeting.";
const STILL_OPEN =
  "The recording is gone from this phone, but the meeting is still open. If you can't end it from home yet, try again in about 15 minutes.";

type Recorder = Parameters<typeof makeFakeAudioRecorder>[0];

const alexStarting = async (recorder: Recorder = {}, { holdSaves = false } = {}) => {
  const couple = await bothJoined();
  const { api, alex, sam, clock } = couple;
  const audioRecorder = makeFakeAudioRecorder(recorder);
  const recordingUploader = makeFakeRecordingUploader(api.receiveUpload);
  const recordingNotesStore = makeFakeRecordingNotesStore();
  let slotAnswersLost = false;
  const requestUploadSlot: LovekeepApi["requestUploadSlot"] = async (...asked) => {
    const answer = await api.requestUploadSlot(...asked);
    return slotAnswersLost ? err("unreachable") : answer;
  };
  const { backToLovekeep } = await alexsPhone(couple, {
    api: { ...api, requestUploadSlot },
    signInWith: { apple: makeFakeSignIn("apple", { outcomes: [ok({ identityToken: "Alex" })] }) },
    audioRecorder,
    recordingUploader,
    recordingNotesStore,
  });
  await agreeToRecordingFromHome();
  const releaseSaves = holdSaves ? recordingNotesStore.holdSaves() : () => {};
  await press("Start recording");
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
  const notesStored = recordingNotesStore.stored;
  const loseSlotAnswers = () => {
    slotAnswersLost = true;
  };
  return { loseSlotAnswers, api, clock, meeting, alex, sam, releaseSaves, notesStored, audioRecorder, recordingUploader, backToLovekeep, statusNow, confirm, holdAfterFailedUpload };
};

const alexRecording = async (...options: Parameters<typeof alexStarting>) => {
  const phone = await alexStarting(...options);
  await waitFor(() => expect(phone.audioRecorder.isRecording()).toBe(true));
  return phone;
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

it("says the recording is gone from this phone until Lovekeep answers", async () => {
  const { api, confirm } = await alexRecording();
  const release = api.holdReplies("discardRecording");
  await press("Discard the recording");
  await confirm("Discard it");

  expect(await screen.findByText("The recording is gone from this phone.")).toBeOnTheScreen();
  await act(async () => release());
  expect(await screen.findByText(OVER)).toBeOnTheScreen();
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

it.each(["while recording", "after a failed upload"])("says the Meeting is still open when Lovekeep refuses a discard %s", async (when) => {
  const { api, alex, meeting, audioRecorder, statusNow, confirm, holdAfterFailedUpload } = await alexRecording();
  if (when === "after a failed upload") await holdAfterFailedUpload();
  await api.requestUploadSlot(alex, meeting.id);

  await press("Discard the recording");
  await confirm("Discard it");

  expect(await screen.findByText(STILL_OPEN)).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  expect(await statusNow()).toBe("in-progress");
  await press("Back to home");
  expect(await screen.findByRole("button", { name: "Record the meeting" })).toBeOnTheScreen();
});

it("ends the Meeting when a recording is discarded after the answer to its upload's slot was lost", async () => {
  const { loseSlotAnswers, statusNow, confirm } = await alexRecording();
  loseSlotAnswers();
  await press(STOP);
  await screen.findByRole("button", { name: "Try the upload again" });

  await press("Discard the recording");
  await confirm("Discard it");

  expect(await screen.findByText(OVER)).toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
});

it("keeps no note, and the Meeting going, when the recorder never started", async () => {
  const { notesStored, statusNow } = await alexStarting({ refuse: "unavailable" });

  expect(await screen.findByText("This phone couldn't record. Please try again.")).toBeOnTheScreen();
  expect(notesStored()).toEqual([]);
  expect(await statusNow()).toBe("in-progress");
});

it("ends the Meeting when the recorder fails to stop after the screen has gone", async () => {
  const { audioRecorder, statusNow } = await alexRecording({ failToStop: true });
  const release = audioRecorder.holdStop();
  await press(STOP);
  await act(() => router.back());

  await act(async () => release());

  expect(await screen.findByRole("button", { name: "Pick when you'll meet" })).toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
});

it("ends the Meeting, and says so, when the recording is too large to send", async () => {
  const { statusNow } = await alexRecording({ sizeBytes: MAX_AUDIO_BYTES + 1 });

  await press(STOP);

  expect(
    await screen.findByText("This recording is too long for Lovekeep to take, so it's been removed. That ends the meeting."),
  ).toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
});

it.each([
  { what: "nothing was recorded", recorder: { sizeBytes: 0 } },
  { what: "the recorder failed", recorder: { failToStop: true } },
])("keeps the Meeting going when $what, though Home loads since", async ({ recorder }) => {
  const { statusNow, notesStored } = await alexRecording(recorder);
  await press(STOP);
  await screen.findByRole("button", { name: "Start recording" });
  expect(notesStored()).toEqual([]);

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

const alexSignsOutDuringTheUpload = async (...options: Parameters<typeof alexStarting>) => {
  const phone = await alexRecording(...options);
  const { recordingUploader, confirm } = phone;
  const release = recordingUploader.holdPuts();
  await press(STOP);
  await press("Back to home");
  await confirm("Go home");
  await press("Your data");
  await press("Sign out");
  await confirm("Sign out");
  await screen.findByRole("button", { name: "Get started" });
  return { ...phone, uploadGoesOn: () => act(async () => release()) };
};

it("ends the Meeting when an upload fails after signing out during it", async () => {
  const { recordingUploader, uploadGoesOn, statusNow } = await alexSignsOutDuringTheUpload();
  recordingUploader.setReachable(false);

  await uploadGoesOn();

  expect(await statusNow()).toBe("ended");
});

it.each([
  { how: "fails", reachable: false, waitedMs: 0 },
  { how: "gets through", reachable: true, waitedMs: 0 },
  { how: "finds its slot has run out", reachable: true, waitedMs: UPLOAD_SLOT_LIFETIME_MS },
])("keeps a new recording made after signing back in when the old one's upload $how", async ({ reachable, waitedMs }) => {
  const { clock, notesStored, recordingUploader, audioRecorder, uploadGoesOn, statusNow } = await alexSignsOutDuringTheUpload();
  await press("Get started");
  await press("Sign in with Apple");
  await press("Record the meeting");
  await press("Start recording");
  await waitFor(() => expect(audioRecorder.isRecording()).toBe(true));
  const newRecordingsNote = notesStored();
  clock.advance(waitedMs);
  recordingUploader.setReachable(reachable);

  await uploadGoesOn();

  expect(await statusNow()).toBe("in-progress");
  expect(notesStored()).toEqual(newRecordingsNote);
  recordingUploader.setReachable(true);
  await press(STOP);
  expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
});

it("takes the recording off the phone with Lovekeep out of reach, and ends the Meeting on coming back to Home once it isn't", async () => {
  const { api, audioRecorder, backToLovekeep, statusNow, confirm } = await alexRecording();
  api.setUnreachable(true);
  await press("Discard the recording");
  await confirm("Discard it");
  expect(await screen.findByText(ENDS_ONCE_ONLINE)).toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  await press("Back to home");
  expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
  expect(screen.queryByText("Meeting under way")).not.toBeOnTheScreen();
  api.setUnreachable(false);
  expect(await statusNow()).toBe("in-progress");

  await backToLovekeep();

  expect(await statusNow()).toBe("ended");
  expect(await screen.findByRole("button", { name: "Pick when you'll meet" })).toBeOnTheScreen();
});

it("says the recording wasn't discarded when Lovekeep had taken it but its answer never came", async () => {
  const { api, meeting, statusNow, confirm } = await alexRecording();
  api.setUnreachable(new Set(["confirmUpload"]));
  await press(STOP);
  await screen.findByRole("button", { name: "Try the upload again" });
  api.uploadMeeting("Alex", meeting.id);
  await press("Discard the recording");
  await confirm("Discard it");

  expect(await screen.findByText("Lovekeep already had this recording, so it wasn't discarded.")).toBeOnTheScreen();
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  expect(await statusNow()).toBe("uploaded");
});

describe("opening Lovekeep with a discard Lovekeep hasn't heard of", () => {
  const alexOpensLovekeep = async ({
    on = "home",
    hearsAtOnce = true,
    answerWasLost = false,
    reachable = true,
    meetingLoads = true,
  } = {}) => {
    const couple = await bothJoined();
    const { api, alex, phoneOf } = couple;
    const started = await api.startMeeting(alex);
    if (!started.ok) throw new Error(started.error);
    const { id } = started.value;
    await api.recordConsent(alex, id);
    const slot = await api.requestUploadSlot(alex, id);
    if (!slot.ok) throw new Error(slot.error);
    const { slotNumber } = slot.value;
    if (answerWasLost) await api.discardRecording(alex, id, slotNumber);
    const recordingNotesStore = makeFakeRecordingNotesStore();
    await recordingNotesStore.save([{ meetingId: id, slotNumber }]);
    let hear = () => {};
    const heard = hearsAtOnce ? Promise.resolve() : new Promise<void>((resolve) => (hear = resolve));
    const slowToHear: LovekeepApi = {
      ...api,
      discardRecording: async (...discard) => {
        await heard;
        if (!reachable) return err("unreachable");
        return api.discardRecording(...discard);
      },
      getMeeting: async (...asked) => (meetingLoads ? api.getMeeting(...asked) : err("unreachable")),
    };
    await renderAppWith(phoneOf(alex, { api: slowToHear, recordingNotesStore }), { openedAt: on === "home" ? "/" : `/record?meeting=${id}` });
    return { api, id, notesStored: recordingNotesStore.stored, hear: () => act(async () => hear()) };
  };

  it("shows Home at once, with that Meeting over, and the next one once Lovekeep hears", async () => {
    const { hear } = await alexOpensLovekeep({ hearsAtOnce: false });

    expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Record the meeting" })).not.toBeOnTheScreen();
    expect(screen.queryByText("Meeting under way")).not.toBeOnTheScreen();
    await hear();

    expect(await screen.findByRole("button", { name: "Pick when you'll meet" })).toBeOnTheScreen();
  });

  it("starts nothing, and says Lovekeep can't be reached, when Start is pressed and Lovekeep still can't be told", async () => {
    const { api, id } = await alexOpensLovekeep({ reachable: false });

    await press("Start a meeting now");

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(screen.queryByText("Are you both OK recording?")).not.toBeOnTheScreen();
    expect(api.meetingInProgress("Alex")).toMatchObject({ id, status: "in-progress" });
  });

  it("starts a new Meeting, and keeps the note, when Lovekeep has ended that one but keeps failing to answer the discard", async () => {
    const { api, id, notesStored } = await alexOpensLovekeep({ answerWasLost: true, reachable: false });

    await press("Start a meeting now");

    expect(await screen.findByText("Are you both OK recording?")).toBeOnTheScreen();
    expect(api.meetingInProgress("Alex")?.id).not.toBe(id);
    expect(notesStored()).toMatchObject([{ meetingId: id }]);
  });

  it("starts nothing when Lovekeep answers neither the discard nor whether that Meeting is over", async () => {
    const { api } = await alexOpensLovekeep({ answerWasLost: true, reachable: false, meetingLoads: false });

    await press("Start a meeting now");

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(api.meetingInProgress("Alex")).toBeUndefined();
  });

  it("says that Meeting is over on the Record screen when Lovekeep has ended it but keeps failing to answer the discard", async () => {
    await alexOpensLovekeep({ on: "record", answerWasLost: true, reachable: false });

    expect(await screen.findByText("This meeting is already over. Start a new one from home.")).toBeOnTheScreen();
  });

  it("offers no recording of that Meeting while Lovekeep can't be told, only another try", async () => {
    await alexOpensLovekeep({ on: "record", reachable: false });

    expect(await screen.findByRole("button", { name: "Try again" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
  });

  it("starts a new Meeting, not that one, when Start is pressed before Lovekeep hears", async () => {
    const { api, id, hear } = await alexOpensLovekeep({ hearsAtOnce: false });
    await press("Start a meeting now");
    await hear();

    expect(await screen.findByText("Are you both OK recording?")).toBeOnTheScreen();
    expect(api.meetingInProgress("Alex")?.id).not.toBe(id);
  });

  it("shows what comes next without waiting for Lovekeep to answer, when Lovekeep had ended that Meeting already", async () => {
    const { hear } = await alexOpensLovekeep({ hearsAtOnce: false, answerWasLost: true });

    expect(await screen.findByRole("button", { name: "Pick when you'll meet" })).toBeOnTheScreen();
    await hear();
  });

  it("offers no Start on the Record screen for that Meeting", async () => {
    await alexOpensLovekeep({ on: "record" });

    expect(await screen.findByText("This meeting is already over. Start a new one from home.")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
  });
});
