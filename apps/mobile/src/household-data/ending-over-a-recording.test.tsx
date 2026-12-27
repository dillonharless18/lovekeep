import { ok } from "@lovekeep/shared";
import { act, screen, waitFor, within } from "@testing-library/react-native";
import { router } from "expo-router";
import { initI18n } from "../i18n";
import { makeFakeRecordersOnOnePhone } from "../recording/fake-audio-recorder";
import { makeFakeRecordingUploader } from "../recording/fake-recording-uploader";
import { makeFakeSignIn } from "../sign-in/fake-sign-in";
import { alexsPhone, bothJoined, signedIn } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { agreeToRecordingFromHome, oneRecorderPerScreen, startRecording, STOP } from "../test-support/recording";

beforeAll(async () => {
  await initI18n("en");
});

const STILL_STOPPING =
  "Your phone is still finishing your recording. If you go ahead now, the recording is deleted and the meeting ends.";
const STILL_UPLOADING =
  "Your recording is still uploading. If you go ahead now and it doesn't get through, the recording is deleted and the meeting ends.";
const STILL_CLEARING = "Your phone is still clearing away a recording you didn't keep. Nothing else is lost.";
const STILL_STARTING = "Your phone is still getting the microphone ready. The recording you were starting won't go ahead.";
const DELETED_TOO = "The recording your phone is still working on is deleted too.";

const alexsPhoneThatRecords = async () => {
  const couple = await bothJoined();
  const { older: recorder, newer } = makeFakeRecordersOnOnePhone();
  const recordingUploader = makeFakeRecordingUploader(couple.api.receiveUpload);
  await alexsPhone(couple, {
    signInWith: { apple: makeFakeSignIn("apple", { outcomes: [ok({ identityToken: "Alex" })] }) },
    recordingUploader,
    audioRecorder: recorder,
    useAudioRecorder: oneRecorderPerScreen(recorder, newer),
  });
  await agreeToRecordingFromHome();
  const uploadGoesOn = recordingUploader.holdPuts();
  return { ...couple, recorder, uploadGoesOn: () => act(async () => uploadGoesOn()) };
};

const leaveForYourData = async () => {
  await act(async () => router.back());
  await press("Your data");
};

const leftWhileStopping = async () => {
  const phone = await alexsPhoneThatRecords();
  await startRecording();
  const stops = phone.recorder.holdStop();
  await press(STOP);
  await leaveForYourData();
  return { ...phone, stops: () => act(async () => stops()) };
};

const leftWhileRecording = async () => {
  const phone = await alexsPhoneThatRecords();
  await startRecording();
  const stops = phone.recorder.holdStop();
  await leaveForYourData();
  return { ...phone, stops: () => act(async () => stops()) };
};

const leftWhileStarting = async () => {
  const phone = await alexsPhoneThatRecords();
  const starts = phone.recorder.holdStart();
  await press("Start recording");
  await waitFor(() => expect(phone.recorder.isStarting()).toBe(true));
  await leaveForYourData();
  return { ...phone, starts: () => act(async () => starts()) };
};

const signedOut = () => screen.findByRole("button", { name: "Get started" });
const theQuestion = async (asks: string) => within(await screen.findByTestId(asks));
const labelsIn = (question: Awaited<ReturnType<typeof theQuestion>>) =>
  question.getAllByRole("button").map((button) => within(button).getByText(/./).props.children);

describe("signing out while the recorder is still stopping", () => {
  it("asks first, says the recording would be lost, and offers staying signed in first", async () => {
    const { stops, uploadGoesOn } = await leftWhileStopping();

    await press("Sign out");

    const question = await theQuestion("sign-out");
    expect(question.getByRole("header", { name: "Sign out now?" })).toBeOnTheScreen();
    expect(question.getByText(STILL_STOPPING)).toBeOnTheScreen();
    expect(labelsIn(question)).toEqual(["Stay signed in", "Sign out"]);
    await stops();
    await uploadGoesOn();
  });

  it("loses nothing when you wait it out, then sign out", async () => {
    const { api, stops, uploadGoesOn } = await leftWhileStopping();
    const meeting = api.meetingInProgress("Alex");
    await press("Sign out");
    await theQuestion("sign-out");

    await stops();
    expect((await theQuestion("sign-out")).getByText(STILL_UPLOADING)).toBeOnTheScreen();
    await uploadGoesOn();
    expect(screen.queryByTestId("sign-out")).not.toBeOnTheScreen();
    await press("Sign out");

    expect(await signedOut()).toBeOnTheScreen();
    expect(meeting && (await api.getMeeting(await signedIn(api, "Alex"), meeting.id))).toMatchObject({
      value: { status: "uploaded" },
    });
  });

  it("ignores a confirmation pressed just as the question changes from the stop to the upload", async () => {
    const { clock, stops, uploadGoesOn } = await leftWhileStopping();
    await press("Sign out");
    await theQuestion("sign-out");
    clock.advance(1000);
    await stops();

    await press("Sign out");

    expect((await theQuestion("sign-out")).getByText(STILL_UPLOADING)).toBeOnTheScreen();
    await uploadGoesOn();
  });

  it("deletes the recording and ends the Meeting, as it said, once you confirm", async () => {
    const { api, clock, recorder, stops, uploadGoesOn } = await leftWhileStopping();
    await press("Sign out");
    await theQuestion("sign-out");
    clock.advance(1000);

    await press("Sign out");
    expect(await signedOut()).toBeOnTheScreen();
    await stops();
    await uploadGoesOn();

    expect(recorder.recordingsOnDevice()).toEqual([]);
    await waitFor(() => expect(api.meetingInProgress("Alex")).toBeUndefined());
  });
});

describe("signing out while something else of the recorder's is under way", () => {
  it("says nothing is lost while a recording you left is still being cleared away", async () => {
    const { stops } = await leftWhileRecording();

    await press("Sign out");

    expect((await theQuestion("sign-out")).getByText(STILL_CLEARING)).toBeOnTheScreen();
    await stops();
    expect(screen.queryByTestId("sign-out")).not.toBeOnTheScreen();
  });

  it("says the recording won't go ahead while the recorder is still starting", async () => {
    const { starts } = await leftWhileStarting();

    await press("Sign out");

    expect((await theQuestion("sign-out")).getByText(STILL_STARTING)).toBeOnTheScreen();
    await starts();
    expect(screen.queryByTestId("sign-out")).not.toBeOnTheScreen();
  });
});

describe("signing in again, once Lovekeep has ended the session, while the recorder is still stopping", () => {
  const offeredToSignInAgain = async () => {
    const phone = await leftWhileStopping();
    await press("Delete account");
    phone.clock.advance(1000);
    phone.api.endSession(phone.alex);
    await press("Delete everything");
    await press("Sign in again");
    return phone;
  };

  it("asks first, and stays where you were when you say not yet", async () => {
    const { stops, uploadGoesOn } = await offeredToSignInAgain();

    const question = await theQuestion("sign-in-again");
    expect(question.getByRole("header", { name: "Sign in again now?" })).toBeOnTheScreen();
    expect(question.getByText(STILL_STOPPING)).toBeOnTheScreen();
    expect(labelsIn(question)).toEqual(["Not yet", "Sign in again"]);
    await press("Not yet");

    expect(screen.queryByTestId("sign-in-again")).not.toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Delete account" })).toBeEnabled();
    await stops();
    await uploadGoesOn();
  });

  it("goes on to sign-in once you confirm", async () => {
    const { clock, stops, uploadGoesOn } = await offeredToSignInAgain();
    await theQuestion("sign-in-again");
    clock.advance(1000);

    await press("Sign in again");

    expect(await signedOut()).toBeOnTheScreen();
    await stops();
    await uploadGoesOn();
  });
});

describe("deleting everything while the recorder is still stopping", () => {
  it("says the recording goes too, until Lovekeep has it", async () => {
    const { stops, uploadGoesOn } = await leftWhileStopping();

    await press("Delete account");

    const question = await theQuestion("delete-household");
    expect(question.getByText(DELETED_TOO)).toBeOnTheScreen();
    await stops();
    expect(question.getByText(DELETED_TOO)).toBeOnTheScreen();
    await uploadGoesOn();
    expect(screen.getByTestId("delete-household")).toBeOnTheScreen();
    expect(question.queryByText(DELETED_TOO)).not.toBeOnTheScreen();
  });
});

describe("a sign-out still waiting for Lovekeep", () => {
  const signOutUnanswered = async () => {
    const phone = await alexsPhoneThatRecords();
    await leaveForYourData();
    const lovekeepAnswers = phone.api.holdReplies("unregisterDeviceToken");
    await press("Sign out");
    await press("Back");
    return { ...phone, lovekeepAnswers: () => act(async () => lovekeepAnswers()) };
  };

  it("doesn't take a recording you went back and started meanwhile", async () => {
    const { lovekeepAnswers, uploadGoesOn } = await signOutUnanswered();
    await press("Record the meeting");
    await startRecording();

    await lovekeepAnswers();

    await press(STOP);
    await uploadGoesOn();
    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  });

  it("still signs out after you went back and recorded nothing", async () => {
    const { lovekeepAnswers } = await signOutUnanswered();

    await lovekeepAnswers();

    expect(await signedOut()).toBeOnTheScreen();
  });
});
