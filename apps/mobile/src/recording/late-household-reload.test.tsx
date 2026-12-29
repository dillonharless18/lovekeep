import { err } from "@lovekeep/shared";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { alexsPhone, alexWithSamNotYetJoined, householdThatCanGo, type Couple } from "../test-support/couple";
import { aSecondPassesOn, press, secondsPass } from "../test-support/on-screen";
import { agreeToRecordingFromHome, startRecording, startRecordingFromHome, STOP } from "../test-support/recording";
import { renderAppWith } from "../test-support/render-app";
import { makeFakeAudioRecorder } from "./fake-audio-recorder";
import { makeFakeRecordingUploader } from "./fake-recording-uploader";

beforeAll(async () => {
  await initI18n("en");
});

const alexOnHome = async (couple: Couple, api = couple.api) => {
  const audioRecorder = makeFakeAudioRecorder();
  const recordingUploader = makeFakeRecordingUploader(couple.api.receiveUpload);
  await renderAppWith(couple.phoneOf(couple.alex, { api, audioRecorder, recordingUploader }));
  return audioRecorder;
};

const saveNamesAndGoBack = async ({ api }: Couple) => {
  await press("Edit names");
  await fireEvent.changeText(await screen.findByLabelText("Your partner's name"), "Sam");
  const saveAnswers = api.holdReplies("updateHousehold");
  await press("Save");
  await press("Back");
  return saveAnswers;
};

const getACode = async () => {
  await press("Invite your partner");
  await press("Get a code");
  await screen.findByText("11111-11111");
};

const seeTheCodeEndAndGoBack = async ({ api, alex }: Couple) => {
  await getACode();
  await api.cancelHouseholdInvite(alex);
  const reloadAnswers = api.holdReplies("getHousehold");
  await secondsPass(5);
  await press("Back");
  return reloadAnswers;
};

const goToHomeFromTheCodeScreenAndGoBack = async ({ api }: Couple) => {
  await getACode();
  await press("I have a code");
  await fireEvent.changeText(await screen.findByLabelText("Your partner's code"), "11111-11111");
  await press("Join");
  await screen.findByText("You're already in this household.");
  const reloadAnswers = api.holdReplies("getHousehold");
  await press("Go to Home");
  await press("Back");
  await screen.findByText("11111-11111");
  await press("Back");
  return reloadAnswers;
};

const RELOADS = [
  ["a save in Edit names", saveNamesAndGoBack],
  ["the invite screen, once its code has ended", seeTheCodeEndAndGoBack],
  ["Go to Home on the code screen", goToHomeFromTheCodeScreenAndGoBack],
] as const;

const expectStillRecordingUntilStopped = async (audioRecorder: ReturnType<typeof makeFakeAudioRecorder>) => {
  await secondsPass(1);
  expect(screen.getByRole("button", { name: STOP })).toBeEnabled();
  expect(audioRecorder.isRecording()).toBe(true);
  await press(STOP);
  expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
};

it.each(RELOADS)("keeps Stop on screen when the Household from %s arrives while recording", async (_, leaveAReloadOut) => {
  const couple = await alexWithSamNotYetJoined();
  const audioRecorder = await alexOnHome(couple);
  const answerArrives = await leaveAReloadOut(couple);
  await startRecordingFromHome();

  await act(async () => answerArrives());

  await expectStillRecordingUntilStopped(audioRecorder);
});

it.each(RELOADS)("keeps recording when the Household after %s can't be loaded", async (_, leaveAReloadOut) => {
  const couple = await alexWithSamNotYetJoined();
  const { api } = couple;
  const saveThatAsksForAReload: typeof api.updateHousehold = async (...save) => {
    await api.updateHousehold(...save);
    return err("email-owned-by-member");
  };
  const audioRecorder = await alexOnHome(couple, { ...api, updateHousehold: saveThatAsksForAReload });
  const answerArrives = await leaveAReloadOut(couple);
  await startRecordingFromHome();

  api.setUnreachable(new Set(["getHousehold"]));
  await act(async () => answerArrives());

  await expectStillRecordingUntilStopped(audioRecorder);
});

it("closes the recorder, leaving no audio, when a reload finds no Household while recording", async () => {
  const couple = await alexWithSamNotYetJoined();
  const { api, householdGoes } = householdThatCanGo(couple);
  const audioRecorder = await alexOnHome(couple, api);
  const reloadAnswers = await seeTheCodeEndAndGoBack(couple);
  await startRecordingFromHome();

  householdGoes();
  await act(async () => reloadAnswers());

  expect(await screen.findByRole("header", { name: "Set up Lovekeep" })).toBeOnTheScreen();
  expect(audioRecorder.isRecording()).toBe(false);
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);
});

it.each([
  { what: "kept", goes: "before" },
  { what: "whose upload then fails", goes: "during" },
  { what: "whose upload fails only then", goes: "after" },
] as const)("removes a recording $what when a reload finds no Household, and never offers it once one loads", async ({ goes }) => {
  const couple = await alexWithSamNotYetJoined();
  const { api, householdGoes, householdComesBack } = householdThatCanGo(couple);
  const audioRecorder = makeFakeAudioRecorder();
  const recordingUploader = makeFakeRecordingUploader(couple.api.receiveUpload);
  const { backToLovekeep } = await alexsPhone(couple, { api, audioRecorder, recordingUploader });
  await startRecordingFromHome();
  recordingUploader.setReachable(false);
  const uploadGoesOn = recordingUploader.holdPuts();
  await press(STOP);
  await press("Back to home");
  aSecondPassesOn(couple.clock);
  await press("Go home");
  const uploadFails = () => act(async () => uploadGoesOn());
  if (goes === "before") await uploadFails();

  householdGoes();
  await backToLovekeep();
  await screen.findByRole("header", { name: "Set up Lovekeep" });
  if (goes === "during") await uploadFails();
  expect(audioRecorder.recordingsOnDevice()).toEqual([]);

  householdComesBack();
  await fireEvent.changeText(screen.getByLabelText("Your name"), "Alex");
  await fireEvent.changeText(screen.getByLabelText("Your partner's name"), "Sam");
  await press("Continue");
  await screen.findByText("Welcome, Alex & Sam");
  if (goes === "after") await uploadFails();
  expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Open the recording" })).not.toBeOnTheScreen();
});

it("keeps Stop on screen when a second Try again is answered while recording", async () => {
  const couple = await alexWithSamNotYetJoined();
  const { api } = couple;
  const audioRecorder = await alexOnHome(couple);
  api.setUnreachable(new Set(["getMeeting"]));
  await agreeToRecordingFromHome();
  await screen.findByRole("button", { name: "Try again" });
  api.setUnreachable(false);
  const firstAnswers = api.holdReplies("getMeeting");
  await press("Try again");
  const secondAnswers = api.holdReplies("getMeeting");
  await press("Try again");
  await act(async () => firstAnswers());
  await startRecording();

  await act(async () => secondAnswers());

  await expectStillRecordingUntilStopped(audioRecorder);
});

it("can start again when Lovekeep says there's no Household, then finds it", async () => {
  const couple = await alexWithSamNotYetJoined();
  const { api } = couple;
  let contradictsItself = true;
  const requestUploadSlot: typeof api.requestUploadSlot = async (...asked) =>
    contradictsItself ? err("household-not-set-up") : api.requestUploadSlot(...asked);
  const audioRecorder = await alexOnHome(couple, { ...api, requestUploadSlot });
  await agreeToRecordingFromHome();

  await press("Start recording");
  expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
  contradictsItself = false;
  await startRecording();

  await expectStillRecordingUntilStopped(audioRecorder);
});

it.each(["requestUploadSlot", "confirmUpload"] as const)(
  "keeps the recording to try again when %s finds no Household after Stop, but Lovekeep then finds it",
  async (contradicted) => {
    const couple = await alexWithSamNotYetJoined();
    const { api } = couple;
    let contradictsItself = false;
    const saysNoHousehold = (call: typeof contradicted) => contradictsItself && call === contradicted;
    const requestUploadSlot: typeof api.requestUploadSlot = async (...asked) =>
      saysNoHousehold("requestUploadSlot") ? err("household-not-set-up") : api.requestUploadSlot(...asked);
    const confirmUpload: typeof api.confirmUpload = async (...asked) =>
      saysNoHousehold("confirmUpload") ? err("household-not-set-up") : api.confirmUpload(...asked);
    const audioRecorder = await alexOnHome(couple, { ...api, requestUploadSlot, confirmUpload });
    await startRecordingFromHome();

    contradictsItself = true;
    await press(STOP);
    await screen.findByRole("button", { name: "Try the upload again" });
    expect(audioRecorder.recordingsOnDevice()).toHaveLength(1);
    contradictsItself = false;
    await press("Try the upload again");

    expect(await screen.findByText("Meeting status: uploaded. Lovekeep has your recording.")).toBeOnTheScreen();
  },
);
