import { err, ok } from "@lovekeep/shared";
import { act, screen, waitFor, within } from "@testing-library/react-native";
import { router } from "expo-router";
import type { LovekeepApi } from "../api/ports";
import type { FakeDepsOverrides } from "../fake-deps";
import { initI18n } from "../i18n";
import { FAKE_DEVICE_TOKEN, makeFakePushRegistration } from "../push/fake-push-registration";
import { makeFakeRecordersOnOnePhone } from "../recording/fake-audio-recorder";
import { makeFakeRecordingUploader } from "../recording/fake-recording-uploader";
import { makeFakeSessionStore } from "../session/fake-session-store";
import { makeFakeSignIn } from "../sign-in/fake-sign-in";
import { alexsPhone, bothJoined, signedIn, type Couple } from "../test-support/couple";
import { answersIn, aSecondPassesOn, press, secondsPass } from "../test-support/on-screen";
import { agreeToRecordingFromHome, oneRecorderPerScreen, startRecording, STOP } from "../test-support/recording";

beforeAll(async () => {
  await initI18n("en");
});

const STILL_STOPPING =
  "Your phone is still finishing your recording. If you go ahead now, the recording is deleted and the meeting ends.";
const STILL_UPLOADING =
  "Your recording is still uploading. If you go ahead now, it may not get through, and then the recording is deleted and the meeting ends.";
const STILL_CLEARING = "Your phone is still clearing away a recording you didn't keep. Nothing else is lost.";
const STILL_STARTING = "Your phone is still getting the microphone ready. The recording you were starting won't go ahead.";
const CANT_BE_SENT =
  "Lovekeep has signed this phone out, so your recording can't be sent, even if you wait. It's deleted, and the meeting ends once you're signed in again.";
const DELETED_TOO = "The recording your phone is still working on is deleted too.";

type Unregistered = Awaited<ReturnType<LovekeepApi["unregisterDeviceToken"]>>;

const alexsPhoneThatRecords = async (overridesFor: (couple: Couple) => FakeDepsOverrides = () => ({})) => {
  const couple = await bothJoined();
  const { older: recorder, newer } = makeFakeRecordersOnOnePhone();
  const recordingUploader = makeFakeRecordingUploader(couple.api.receiveUpload);
  await alexsPhone(couple, {
    signInWith: { apple: makeFakeSignIn("apple", { outcomes: [ok({ identityToken: "Alex" })] }) },
    recordingUploader,
    audioRecorder: recorder,
    useAudioRecorder: oneRecorderPerScreen(recorder, newer),
    ...overridesFor(couple),
  });
  await agreeToRecordingFromHome();
  const uploadGoesOn = recordingUploader.holdPuts();
  return { ...couple, recorder, uploadGoesOn: () => act(async () => uploadGoesOn()) };
};

const leaveForYourData = async () => {
  await act(async () => router.back());
  await press("Your data");
};

const leftWhileStopping = async (overridesFor?: (couple: Couple) => FakeDepsOverrides) => {
  const phone = await alexsPhoneThatRecords(overridesFor);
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
describe("signing out while the recorder is still stopping", () => {
  it("asks first, says the recording would be lost, and offers staying signed in first", async () => {
    const { stops, uploadGoesOn } = await leftWhileStopping();

    await press("Sign out");

    const question = await theQuestion("sign-out");
    expect(question.getByRole("header", { name: "Sign out now?" })).toBeOnTheScreen();
    expect(question.getByText(STILL_STOPPING)).toBeOnTheScreen();
    expect(answersIn(question)).toEqual(["Stay signed in", "Sign out"]);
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
    aSecondPassesOn(clock);
    await stops();

    await press("Sign out");

    expect((await theQuestion("sign-out")).getByText(STILL_UPLOADING)).toBeOnTheScreen();
    await uploadGoesOn();
  });

  it("deletes the recording and ends the Meeting, as it said, once you confirm", async () => {
    const { api, clock, recorder, stops, uploadGoesOn } = await leftWhileStopping();
    const meeting = api.meetingInProgress("Alex");
    await press("Sign out");
    await theQuestion("sign-out");
    aSecondPassesOn(clock);

    await press("Sign out");
    expect(await signedOut()).toBeOnTheScreen();
    await stops();
    await uploadGoesOn();

    expect(recorder.recordingsOnDevice()).toEqual([]);
    expect(meeting && (await api.getMeeting(await signedIn(api, "Alex"), meeting.id))).toMatchObject({
      value: { status: "ended" },
    });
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
    aSecondPassesOn(phone.clock);
    phone.api.endSession(phone.alex);
    await press("Delete everything");
    await press("Sign in again");
    return phone;
  };

  it("asks first, says the recording can't be sent, and changes nothing when you say not yet", async () => {
    const { stops } = await offeredToSignInAgain();

    const question = await theQuestion("sign-in-again");
    expect(question.getByRole("header", { name: "Sign in again now?" })).toBeOnTheScreen();
    expect(question.getByText(CANT_BE_SENT)).toBeOnTheScreen();
    expect(answersIn(question)).toEqual(["Not yet", "Sign in again"]);
    await press("Not yet");

    expect(screen.queryByTestId("sign-in-again")).not.toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Delete account" })).toBeEnabled();
    await stops();
  });

  const theRecordingIsGoneAndTheMeetingEndsOnceBack = async ({ api, recorder }: Awaited<ReturnType<typeof offeredToSignInAgain>>) => {
    const meeting = api.meetingInProgress("Alex");
    expect(recorder.recordingsOnDevice()).toEqual([]);
    await press("Get started");
    await press("Sign in with Apple");
    expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
    expect(meeting && (await api.getMeeting(await signedIn(api, "Alex"), meeting.id))).toMatchObject({
      value: { status: "ended" },
    });
  };

  it("signs the phone out, as it said, when the stop ends after you say not yet", async () => {
    const phone = await offeredToSignInAgain();
    await press("Not yet");

    await phone.stops();

    expect(await signedOut()).toBeOnTheScreen();
    await theRecordingIsGoneAndTheMeetingEndsOnceBack(phone);
  });

  it("goes on to sign-in once you confirm", async () => {
    const phone = await offeredToSignInAgain();
    await theQuestion("sign-in-again");
    aSecondPassesOn(phone.clock);

    await press("Sign in again");

    expect(await signedOut()).toBeOnTheScreen();
    await phone.stops();
    await theRecordingIsGoneAndTheMeetingEndsOnceBack(phone);
  });
});

describe("an empty recording from a recorder whose screen has gone", () => {
  it("leaves the Meeting going when nobody ended the session", async () => {
    const { api, recorder, stops } = await leftWhileStopping();
    recorder.nextRecordingHolds(0);

    await stops();

    expect(api.meetingInProgress("Alex")).toMatchObject({ status: "in-progress" });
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

describe("going back while a sign-out waits for Lovekeep", () => {
  const STILL_SIGNED_IN =
    "You're still signed in. Lovekeep didn't sign you out, because you'd started to record. Sign out again from Your data when you're ready.";
  const COULDNT_SIGN_OUT =
    "You're still signed in. Lovekeep couldn't sign you out just now. Wait a minute, then sign out again from Your data.";

  const whenTold = async <Phone,>(
    open: (overridesFor: (couple: Couple) => FakeDepsOverrides) => Promise<Phone>,
    first: (couple: Couple) => FakeDepsOverrides = () => ({}),
  ) => {
    const answers: ((instead?: Unregistered) => void)[] = [];
    const phone = await open((couple) => ({
      api: {
        ...couple.api,
        unregisterDeviceToken: async (...asked) => {
          const unregistered = await couple.api.unregisterDeviceToken(...asked);
          return (await new Promise<Unregistered | undefined>((answer) => answers.push(answer))) ?? unregistered;
        },
      },
      ...first(couple),
    }));
    const lovekeepAnswers = (press = 1, instead?: Unregistered) => act(async () => answers[press - 1]?.(instead));
    return { ...phone, lovekeepAnswers, asked: () => answers.length };
  };

  const confirm = async ({ clock }: Couple) => {
    await press("Sign out");
    await theQuestion("sign-out");
    aSecondPassesOn(clock);
    await press("Sign out");
  };

  it.each(["a stop", "an upload"])("still signs out when you confirmed it over %s", async (underWay) => {
    const phone = await whenTold(leftWhileStopping);
    if (underWay === "an upload") await phone.stops();
    await confirm(phone);
    await press("Back");

    await phone.lovekeepAnswers();

    expect(await signedOut()).toBeOnTheScreen();
    expect(phone.recorder.recordingsOnDevice()).toEqual([]);
    await phone.stops();
    await phone.uploadGoesOn();
  });

  const signOutThenBack = async (first?: (couple: Couple) => FakeDepsOverrides) => {
    const phone = await whenTold(alexsPhoneThatRecords, first);
    await leaveForYourData();
    await press("Sign out");
    await press("Back");
    return phone;
  };

  const recordFromHome = async () => {
    await press("Record the meeting");
    await startRecording();
  };

  const recordAndLeaveItUploading = async ({ clock }: Couple) => {
    await recordFromHome();
    await press(STOP);
    await press("Back to home");
    aSecondPassesOn(clock);
    await press("Go home");
  };

  const keepsTheRecordingAndSaysSo = async ({ api, uploadGoesOn }: Awaited<ReturnType<typeof alexsPhoneThatRecords>>) => {
    expect(await screen.findByText(STILL_SIGNED_IN)).toBeOnTheScreen();
    expect(api.devicesOf("Alex")).toEqual([FAKE_DEVICE_TOKEN]);
    await press("OK");
    expect(screen.queryByText(STILL_SIGNED_IN)).not.toBeOnTheScreen();
    await press(STOP);
    await uploadGoesOn();
    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  };

  it("keeps a recording you started meanwhile, your sign-in and your reminders, and says so", async () => {
    const phone = await signOutThenBack();
    await recordFromHome();

    await phone.lovekeepAnswers();

    await keepsTheRecordingAndSaysSo(phone);
  });

  it("does the same when the phone's push token was what it waited for", async () => {
    let tokenComes = () => {};
    const pushRegistration = makeFakePushRegistration({ issued: new Promise((issued) => (tokenComes = issued)) });
    const phone = await signOutThenBack(() => ({ pushRegistration }));
    await recordFromHome();

    await act(async () => tokenComes());

    await keepsTheRecordingAndSaysSo(phone);
  });

  it("says so on Home when the recording you started is already uploading", async () => {
    const phone = await signOutThenBack();
    await recordAndLeaveItUploading(phone);

    await phone.lovekeepAnswers();

    expect(await screen.findByText(STILL_SIGNED_IN)).toBeOnTheScreen();
    await phone.uploadGoesOn();
  });

  it("still signs out when you recorded nothing", async () => {
    const { lovekeepAnswers } = await signOutThenBack();

    await lovekeepAnswers();

    expect(await signedOut()).toBeOnTheScreen();
  });

  it.each([
    ["ended the session", "signed-out"],
    ["deleted the Household", "household-not-set-up"],
  ] as const)("signs out, never saying you're still signed in, when Lovekeep has %s", async (_, error) => {
    const { lovekeepAnswers } = await signOutThenBack();
    await recordFromHome();

    await lovekeepAnswers(1, err(error));

    expect(await signedOut()).toBeOnTheScreen();
    expect(screen.queryByText(STILL_SIGNED_IN)).not.toBeOnTheScreen();
  });

  it.each([
    ["can't be reached", "unreachable"],
    ["is getting too much from this phone", "rate-limited"],
  ] as const)("says you're still signed in, wherever you went, when Lovekeep %s", async (_, error) => {
    const phone = await whenTold(leftWhileStopping);
    await confirm(phone);
    await press("Back");
    await act(async () => router.push("/agenda"));

    await phone.lovekeepAnswers(1, err(error));

    expect(await screen.findByText(COULDNT_SIGN_OUT)).toBeOnTheScreen();
    expect(phone.api.devicesOf("Alex")).toEqual([FAKE_DEVICE_TOKEN]);
    await press("OK");
    expect(screen.queryByText(COULDNT_SIGN_OUT)).not.toBeOnTheScreen();
    await phone.stops();
    await phone.uploadGoesOn();
  });

  const signedOutAgainOverTheUpload = async () => {
    const phone = await signOutThenBack();
    await recordAndLeaveItUploading(phone);
    await press("Your data");
    await confirm(phone);
    await waitFor(() => expect(phone.asked()).toBe(2));
    return phone;
  };

  const thePhoneIsSignedOutAndNotRegistered = async ({ api }: Couple) => {
    expect(await signedOut()).toBeOnTheScreen();
    expect(api.devicesOf("Alex")).toEqual([]);
  };

  it.each([
    ["in order", [1, 2]],
    ["the other way round", [2, 1]],
    ["for the first alone", [1]],
    ["for the second alone", [2]],
  ])("signs out, with no phone left registered, when two sign-outs are answered %s", async (_, order) => {
    const phone = await signedOutAgainOverTheUpload();

    for (const press of order) await phone.lovekeepAnswers(press);

    await thePhoneIsSignedOutAndNotRegistered(phone);
    await phone.uploadGoesOn();
  });

  it("keeps your reminders when the second sign-out fails and the first is answered after it", async () => {
    const { api, lovekeepAnswers, uploadGoesOn } = await signedOutAgainOverTheUpload();

    await lovekeepAnswers(2, err("unreachable"));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    await lovekeepAnswers(1);

    expect(api.devicesOf("Alex")).toEqual([FAKE_DEVICE_TOKEN]);
    expect(screen.getByTestId("sign-out")).toBeOnTheScreen();
    await uploadGoesOn();
  });

  it("registers for reminders again on Home when Lovekeep's answer and the first try were lost", async () => {
    const { api, lovekeepAnswers } = await signOutThenBack();
    await press("Your data");
    api.setUnreachable(new Set(["registerDeviceToken"]));
    await lovekeepAnswers(1, err("unreachable"));
    expect(api.devicesOf("Alex")).toEqual([]);
    api.setUnreachable(false);

    await press("Back");

    await waitFor(() => expect(api.devicesOf("Alex")).toEqual([FAKE_DEVICE_TOKEN]));
  });

  const clearsInFiveSeconds = (sessionToken: string) => {
    const clear = () => new Promise<void>((cleared) => setTimeout(cleared, 5000));
    return { sessionStore: { ...makeFakeSessionStore(sessionToken), clear } };
  };

  it.each([
    ["while the sign-out waits", [["reload"], ["sign-out"]]],
    ["just before Lovekeep accepts the sign-out", [["reload", "sign-out"]]],
    ["while the phone clears its storage", [["sign-out", "reload"]]],
  ] as const)("doesn't retry a failed registration when a Household reload is answered %s", async (_, redraws) => {
    const phone = await signOutThenBack(({ api, alex }) => {
      api.setUnreachable(new Set(["registerDeviceToken"]));
      return clearsInFiveSeconds(alex);
    });
    phone.api.setUnreachable(false);
    const answers = { reload: phone.api.holdReplies("getHousehold"), "sign-out": phone.lovekeepAnswers };
    await press("Your data");
    await press("Back");

    for (const beforeTheRedraw of redraws) {
      await act(async () => {
        for (const answered of beforeTheRedraw) {
          await answers[answered]();
          await jest.advanceTimersByTimeAsync(0);
        }
      });
    }
    await secondsPass(5);

    await thePhoneIsSignedOutAndNotRegistered(phone);
  });

  it("ignores a Sign out pressed while the phone clears its storage, and registers the next sign-in", async () => {
    const phone = await signOutThenBack(({ alex }) => clearsInFiveSeconds(alex));
    await phone.lovekeepAnswers();
    await press("Your data");
    await press("Sign out");
    await phone.lovekeepAnswers(2, err("unreachable"));

    await secondsPass(5);

    await thePhoneIsSignedOutAndNotRegistered(phone);
    await press("Get started");
    await press("Sign in with Apple");
    await waitFor(() => expect(phone.api.devicesOf("Alex")).toEqual([FAKE_DEVICE_TOKEN]));
  });

  describe("and no answer comes", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const signOutHeldAt = async (call: "registerDeviceToken" | "unregisterDeviceToken") => {
      let goesOn = () => {};
      const phone = await signOutThenBack(({ api }) => {
        goesOn = api.holdReplies(call);
        return {};
      });
      phone.api.holdReplies(call)();
      await secondsPass(9);
      expect(screen.queryByText(COULDNT_SIGN_OUT)).not.toBeOnTheScreen();
      await secondsPass(1);
      expect(await screen.findByText(COULDNT_SIGN_OUT)).toBeOnTheScreen();
      return { ...phone, goesOn: () => act(async () => goesOn()) };
    };

    it("gives up after 10 seconds and says so, and a late answer leaves the phone registered", async () => {
      const { api, goesOn, lovekeepAnswers } = await signOutHeldAt("unregisterDeviceToken");
      await goesOn();
      expect(api.devicesOf("Alex")).toEqual([]);

      await lovekeepAnswers();

      expect(api.devicesOf("Alex")).toEqual([FAKE_DEVICE_TOKEN]);
    });

    it("gives up on a registration after 10 seconds, and the next sign-out still waits for it", async () => {
      const phone = await signOutHeldAt("registerDeviceToken");
      await press("Your data");
      await press("Sign out");

      await phone.goesOn();
      await phone.lovekeepAnswers();

      await thePhoneIsSignedOutAndNotRegistered(phone);
    });
  });
});
