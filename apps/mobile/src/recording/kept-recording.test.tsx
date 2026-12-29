import { ok } from "@lovekeep/shared";
import { act, screen, within } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { makeFakeSignIn } from "../sign-in/fake-sign-in";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { answersIn, aSecondPassesOn, press } from "../test-support/on-screen";
import { agreeToRecordingFromHome, startRecording, STOP } from "../test-support/recording";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});

const KEPT = /^A recording on this phone hasn't reached Lovekeep yet\./;
const OPEN_IT = "Send or discard the recording";
const TRY_AGAIN = "Try the upload again";
const UPLOADED = "Meeting status: uploaded. Lovekeep has your recording.";
const UNREACHABLE = "We couldn't reach Lovekeep. Please try again.";

const alexRecording = async () => {
  const couple = await bothJoined();
  const { api, alex, clock } = couple;
  const audioRecorder = makeFakeAudioRecorder();
  const recordingUploader = makeFakeRecordingUploader(api.receiveUpload);
  const signInWith = {
    apple: makeFakeSignIn("apple", { outcomes: [ok({ identityToken: "Alex" })] }),
    google: makeFakeSignIn("google", { outcomes: [ok({ identityToken: "Sam" })] }),
  };
  api.registerIdentityToken("Sam", "google");
  await alexsPhone(couple, { audioRecorder, recordingUploader, signInWith });
  await agreeToRecordingFromHome();
  await startRecording();
  const meeting = api.meetingInProgress("Alex");
  if (!meeting) throw new Error("Alex started a Meeting");
  const statusNow = async () => {
    const loaded = await api.getMeeting(alex, meeting.id);
    return loaded.ok ? loaded.value.status : loaded.error;
  };
  const confirm = async (name: string) => {
    aSecondPassesOn(clock);
    await press(name);
  };
  return { audioRecorder, recordingUploader, statusNow, confirm };
};
type Phone = Awaited<ReturnType<typeof alexRecording>>;

const leaveDuringTheUpload = async ({ confirm }: Phone) => {
  await press("Back to home");
  await confirm("Go home");
};

const uploadFailsOnceLeft = async () => {
  const phone = await alexRecording();
  const uploadGoesOn = phone.recordingUploader.holdPuts();
  await press(STOP);
  await leaveDuringTheUpload(phone);
  phone.recordingUploader.setReachable(false);
  await act(async () => uploadGoesOn());
  await screen.findByText(KEPT);
  return phone;
};

const sendsFromHome = async ({ recordingUploader, audioRecorder, statusNow }: Phone) => {
  recordingUploader.setReachable(true);
  await press(OPEN_IT);
  await press(TRY_AGAIN);
  expect(await screen.findByText(UPLOADED)).toBeOnTheScreen();
  expect(await statusNow()).toBe("uploaded");
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
  await press("Back to home");
  await screen.findByRole("button", { name: "Start a meeting now" });
  expect(screen.queryByText(KEPT)).not.toBeOnTheScreen();
};

it("keeps a recording whose upload fails once you've gone home, with its Meeting going, and sends it from there", async () => {
  const phone = await uploadFailsOnceLeft();

  expect(phone.audioRecorder.recordingsOnDevice()).toHaveLength(1);
  expect(await phone.statusNow()).toBe("in-progress");
  await sendsFromHome(phone);
});

it("goes home unasked with a recording it couldn't upload, says it's kept, and sends it from there", async () => {
  const phone = await alexRecording();
  phone.recordingUploader.setReachable(false);
  await press(STOP);
  expect(await screen.findByText(/^You can go home: Lovekeep keeps this recording/)).toBeOnTheScreen();

  await press("Back to home");

  expect(await screen.findByText(KEPT)).toBeOnTheScreen();
  expect(phone.audioRecorder.recordingsOnDevice()).toHaveLength(1);
  await sendsFromHome(phone);
});

it("offers the recording, not Start, on a Record screen that waited for its upload to fail", async () => {
  const phone = await alexRecording();
  const uploadGoesOn = phone.recordingUploader.holdPuts();
  await press(STOP);
  await leaveDuringTheUpload(phone);
  await press("Record the meeting");
  await screen.findByText("Uploading your recording…");
  phone.recordingUploader.setReachable(false);

  await act(async () => uploadGoesOn());

  expect(await screen.findByRole("button", { name: TRY_AGAIN })).toBeOnTheScreen();
  expect(screen.getByRole("alert")).toHaveTextContent(UNREACHABLE);
  expect(screen.queryByRole("button", { name: "Start recording" })).not.toBeOnTheScreen();
});

it("asks to end the Meeting in words that fit the recording this phone keeps, and why it can't end yet", async () => {
  const { confirm } = await uploadFailsOnceLeft();
  await press("End this meeting");
  const question = within(await screen.findByTestId("end-meeting"));
  expect(
    question.getByText("End this meeting for both of you? The recording stays on this phone. Send it or discard it before you start a new meeting."),
  ).toBeOnTheScreen();

  await confirm("End it");

  expect(await question.findByText(/^Lovekeep is still expecting the recording on this phone/)).toBeOnTheScreen();
});

describe("ending the session with a recording kept", () => {
  const WOULD_GO =
    "This phone is keeping a recording Lovekeep doesn't have yet. If you go ahead now, the recording is deleted, and its meeting ends if it's still going on this phone.";

  it("asks before signing out, and keeps the recording when you stay", async () => {
    const { audioRecorder } = await uploadFailsOnceLeft();
    await press("Your data");
    await press("Sign out");

    const question = within(await screen.findByTestId("sign-out"));
    expect(question.getByText(WOULD_GO)).toBeOnTheScreen();
    expect(answersIn(question)).toEqual(["Stay signed in", "Sign out"]);
    await press("Stay signed in");
    await press("Back");

    expect(await screen.findByText(KEPT)).toBeOnTheScreen();
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
  });

  it.each([
    ["the same person", "Sign in with Apple", "Start a meeting now"],
    ["the partner", "Sign in with Google", "End this meeting"],
  ])("removes the recording once you sign out, and never offers it to %s signing in next", async (_, signIn, thenShown) => {
    const { audioRecorder, confirm } = await uploadFailsOnceLeft();
    await press("Your data");
    await press("Sign out");
    await confirm("Sign out");
    await press("Get started");
    expect(audioRecorder.recordingsOnDevice()).toEqual([]);

    await press(signIn);

    expect(await screen.findByRole("button", { name: thenShown })).toBeOnTheScreen();
    expect(screen.queryByText(KEPT)).not.toBeOnTheScreen();
  });
});
