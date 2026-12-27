import { act, screen } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { agreeToRecordingFromHome, startRecording } from "../test-support/recording";

beforeAll(async () => {
  await initI18n("en");
});

const START_RECORDING = "Start recording";

const alexIsReadyToRecord = async () => {
  const couple = await bothJoined();
  await alexsPhone(couple);
  await agreeToRecordingFromHome();
  await screen.findByRole("button", { name: START_RECORDING });
  return couple;
};

it("leaves the Meeting free to end at once when you go home while Lovekeep is asked about it", async () => {
  const { api, clock } = await alexIsReadyToRecord();
  const lovekeepAnswers = api.holdReplies("getMeeting");
  await press(START_RECORDING);
  await press("Back to home");
  await act(async () => lovekeepAnswers());

  await press("End this meeting");
  clock.advance(1000);
  await press("End it");

  expect(await screen.findByRole("button", { name: "Start a meeting now" })).toBeOnTheScreen();
});

it("records nothing while Lovekeep can't say how the Meeting stands, and offers Start again once it can", async () => {
  const { api } = await alexIsReadyToRecord();
  api.setUnreachable(new Set(["getMeeting"]));

  await press(START_RECORDING);

  expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: START_RECORDING })).not.toBeOnTheScreen();
  api.setUnreachable(false);
  await press("Try again");
  await startRecording();
});
