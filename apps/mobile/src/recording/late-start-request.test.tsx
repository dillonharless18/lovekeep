import { act, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { press, secondsPass } from "../test-support/on-screen";
import { agreeToRecordingFromHome, startRecording, STOP } from "../test-support/recording";
import { makeFakeAudioRecorder, type FakeRecorderOptions } from "./fake-audio-recorder";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const START = "Start recording";
const TRY_AGAIN = "Try the upload again";
const UPLOADING = "Uploading your recording…";
const UPLOADED = "Meeting status: uploaded. Lovekeep has your recording.";
const OVER = "The recording is gone, and this meeting is over. Start a new one from home.";
const UNREACHABLE = "We couldn't reach Lovekeep. Please try again.";

const alexReadyToRecord = async (recorderOptions: FakeRecorderOptions = {}) => {
  const couple = await bothJoined();
  const { api, clock, alex } = couple;
  let stored = 0;
  const recordingUploader = makeFakeRecordingUploader((slot, sizeBytes) => {
    stored += 1;
    return api.receiveUpload(slot, sizeBytes);
  });
  const audioRecorder = makeFakeAudioRecorder(recorderOptions);
  await alexsPhone(couple, { recordingUploader, audioRecorder });
  await agreeToRecordingFromHome();
  const meeting = api.meetingInProgress("Alex");
  if (!meeting) throw new Error("Alex started a Meeting");
  const statusAtLovekeep = async () => {
    const now = await api.getMeeting(alex, meeting.id);
    return now.ok ? now.value.status : now.error;
  };
  return {
    api,
    clock,
    audioRecorder,
    recordingUploader,
    statusAtLovekeep,
    audioArrives: () => waitFor(() => expect(stored).toBe(1)),
  };
};

const aFirstStartGaveUp = async () => {
  const ready = await alexReadyToRecord();
  const firstRequestLands = ready.api.holdNextRequest("requestUploadSlot");
  await press(START);
  await secondsPass(10);
  await screen.findByText(UNREACHABLE);
  return { ...ready, lateRequestLands: () => act(async () => firstRequestLands()) };
};
type Test = Awaited<ReturnType<typeof aFirstStartGaveUp>>;

const leaveDuringTheUpload = async ({ clock, audioRecorder }: Pick<Test, "clock" | "audioRecorder">) => {
  await press("Back to home");
  clock.advance(1000);
  await press("Go home");
  expect(screen.queryByText(UPLOADING)).not.toBeOnTheScreen();
  expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
};

const endFromHome = async ({ clock }: Pick<Test, "clock">) => {
  await press("End this meeting");
  clock.advance(1000);
  await press("End it");
};

const moments = [
  {
    when: "while the audio is being sent",
    stopAndReachIt: async ({ recordingUploader }: Test) => {
      const sent = recordingUploader.holdPuts();
      await press(STOP);
      return sent;
    },
  },
  {
    when: "once the audio has arrived, before the confirm",
    stopAndReachIt: async ({ api, audioArrives }: Test) => {
      const confirmed = api.holdNextRequest("confirmUpload");
      await press(STOP);
      await audioArrives();
      return confirmed;
    },
  },
] as const;

describe("a first Start's request that Lovekeep handles late, with a second Start's recording in use", () => {
  it.each(moments)("doesn't disturb the upload when it lands $when", async ({ stopAndReachIt }) => {
    const test = await aFirstStartGaveUp();
    await startRecording();
    const uploadGoesOn = await stopAndReachIt(test);
    await screen.findByText(UPLOADING);

    await test.lateRequestLands();
    await act(async () => uploadGoesOn());

    expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
    expect(await test.statusAtLovekeep()).toBe("uploaded");
  });

  it.each(moments)("loses no recording when it lands $when and you have left the screen", async ({ stopAndReachIt }) => {
    const test = await aFirstStartGaveUp();
    await startRecording();
    const uploadGoesOn = await stopAndReachIt(test);
    await screen.findByText(UPLOADING);
    await leaveDuringTheUpload(test);

    await test.lateRequestLands();
    await act(async () => uploadGoesOn());

    await waitFor(async () => expect(await test.statusAtLovekeep()).toBe("uploaded"));
  });

  it("lets a discard end the Meeting straight away", async () => {
    const test = await aFirstStartGaveUp();
    await startRecording();
    await test.lateRequestLands();

    await press("Discard the recording");
    test.clock.advance(1000);
    await press("Discard it");

    expect(await screen.findByText(OVER)).toBeOnTheScreen();
    expect(await test.statusAtLovekeep()).toBe("ended");
  });

  it("still counts as recording from home while the upload you left is under way, so the Meeting isn't ended", async () => {
    const test = await aFirstStartGaveUp();
    await startRecording();
    const uploadGoesOn = test.recordingUploader.holdPuts();
    await press(STOP);
    await screen.findByText(UPLOADING);
    await leaveDuringTheUpload(test);
    await test.lateRequestLands();

    await endFromHome(test);

    expect(await screen.findByRole("alert")).toHaveTextContent(/^A recording of this meeting may be under way/);
    await act(async () => uploadGoesOn());
    await waitFor(async () => expect(await test.statusAtLovekeep()).toBe("uploaded"));
  });

  it.each([
    { which: "still running", says: /^A recording of this meeting may be under way/, thenItIs: async () => {} },
    {
      which: "kept after an upload that failed",
      says: /^Lovekeep is still expecting the recording on this phone/,
      thenItIs: async ({ recordingUploader }: Test) => {
        recordingUploader.setReachable(false);
        await press(STOP);
        await screen.findByRole("button", { name: "Try the upload again" });
      },
    },
  ])("doesn't end the Meeting from a home opened over the Record screen while its recording is $which", async ({ says, thenItIs }) => {
    const test = await aFirstStartGaveUp();
    await startRecording();
    await test.lateRequestLands();
    await thenItIs(test);
    await act(async () => router.push("/"));

    await endFromHome(test);

    expect(await screen.findByRole("alert")).toHaveTextContent(says);
    expect(await test.statusAtLovekeep()).toBe("in-progress");
  });

  it("records and uploads when it lands just before the second Start's own request", async () => {
    const test = await aFirstStartGaveUp();
    const secondRequestLands = test.api.holdNextRequest("requestUploadSlot");
    await press(START);
    await test.lateRequestLands();
    await act(async () => secondRequestLands());

    await press(STOP);

    expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  });
});

describe("a second try at an upload whose first try got a slot, when the Meeting can't be looked at", () => {
  const aFirstTryFailed = async () => {
    const ready = await alexReadyToRecord();
    const { api, recordingUploader } = ready;
    await startRecording();
    recordingUploader.setReachable(false);
    await press(STOP);
    await screen.findByRole("button", { name: TRY_AGAIN });
    recordingUploader.setReachable(true);
    api.setUnreachable(new Set(["getMeeting"]));
    return ready;
  };

  it("uploads with the screen open", async () => {
    await aFirstTryFailed();

    await press(TRY_AGAIN);

    expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  });

  it("uploads once you have left the screen", async () => {
    const { api, clock, audioRecorder, statusAtLovekeep } = await aFirstTryFailed();
    const slotAnswered = api.holdNextRequest("requestUploadSlot");
    await press(TRY_AGAIN);
    await leaveDuringTheUpload({ clock, audioRecorder });

    await act(async () => slotAnswered());

    await waitFor(() => expect(audioRecorder.recordingsOnDevice()).toEqual([]));
    api.setUnreachable(false);
    expect(await statusAtLovekeep()).toBe("uploaded");
  });
});

it("ends the Meeting straight away from home when the late request landed and nobody pressed Start again", async () => {
  const test = await aFirstStartGaveUp();
  await test.lateRequestLands();
  await press("Back to home");

  await endFromHome(test);

  expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
  expect(await test.statusAtLovekeep()).toBe("ended");
});

describe("a Start whose recorder leaves nothing on the phone", () => {
  it.each(["microphone-denied", "unavailable"] as const)("lets you end the Meeting straight away from home when it's refused as %s", async (refuse) => {
    const test = await alexReadyToRecord({ refuse });
    await press(START);
    await screen.findByRole("alert");
    await press("Back to home");

    await endFromHome(test);

    expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
    expect(await test.statusAtLovekeep()).toBe("ended");
  });

  it.each([
    { how: "succeeds", options: {} },
    { how: "is refused", options: { refuse: "microphone-denied" } },
  ] as const)("lets you end the Meeting straight away from home when you left before it $how", async ({ options }) => {
    const test = await alexReadyToRecord(options);
    const recorderStarts = test.audioRecorder.holdStart();
    await press(START);
    await waitFor(() => expect(test.audioRecorder.isStarting()).toBe(true));
    await press("Back to home");
    await act(async () => recorderStarts());

    await endFromHome(test);

    expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
    expect(await test.statusAtLovekeep()).toBe("ended");
  });
});
