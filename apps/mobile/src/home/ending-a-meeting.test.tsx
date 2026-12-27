import { UPLOAD_SLOT_LIFETIME_MS } from "@lovekeep/shared";
import { act, screen, within } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined, samsPhone } from "../test-support/couple";
import { press } from "../test-support/on-screen";

beforeAll(async () => {
  await initI18n("en");
});

const START = "Start a meeting now";
const END = "End this meeting";
const UNDER_WAY =
  "A recording of this meeting may be under way, so it can't be ended yet. Wait a while, then try again.";

const alexStartedAMeeting = async () => {
  const couple = await bothJoined();
  const { api, alex, clock } = couple;
  const started = await api.startMeeting(alex);
  if (!started.ok) throw new Error(started.error);
  const { id } = started.value;
  const statusNow = async () => {
    const loaded = await api.getMeeting(alex, id);
    return loaded.ok ? loaded.value.status : loaded.error;
  };
  const confirmEnding = async () => {
    clock.advance(1000);
    await press("End it");
  };
  return { couple, api, alex, clock, id, statusNow, confirmEnding };
};

const alexIsRecording = async () => {
  const meeting = await alexStartedAMeeting();
  await meeting.api.recordConsent(meeting.alex, meeting.id);
  const slot = await meeting.api.requestUploadSlot(meeting.alex, meeting.id);
  if (!slot.ok) throw new Error(slot.error);
  return { ...meeting, slot: slot.value };
};

it("lets the partner end a Meeting the other started, after asking, and start a new one", async () => {
  const { couple, id, statusNow, confirmEnding } = await alexStartedAMeeting();
  await samsPhone(couple);

  await press(END);
  const question = within(screen.getByTestId("end-meeting"));
  expect(question.getByText("End this meeting? This won't stop a recording on Alex's phone, so check with Alex first.")).toBeOnTheScreen();
  expect(question.getAllByRole("button").map((button) => button.props.accessibilityLabel)).toEqual([
    "Keep it going",
    "End it",
  ]);
  expect(await statusNow()).toBe("in-progress");
  await confirmEnding();

  expect(await screen.findByText("No meeting scheduled yet")).toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
  await press(START);
  expect(await screen.findByText("Are you both OK recording?")).toBeOnTheScreen();
  expect(couple.api.meetingInProgress("Sam")?.id).not.toBe(id);
});

it("takes neither answer while the end is being sent", async () => {
  const { couple, api, confirmEnding } = await alexStartedAMeeting();
  await samsPhone(couple);
  await press(END);
  const endAnswers = api.holdReplies("endMeeting");
  await confirmEnding();

  expect(screen.getByRole("button", { name: "Keep it going" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "End it" })).toBeDisabled();
  await act(async () => endAnswers());
  expect(await screen.findByRole("button", { name: START })).toBeOnTheScreen();
});

it("lets the Member who started a Meeting end it", async () => {
  const { couple, statusNow, confirmEnding } = await alexStartedAMeeting();
  await alexsPhone(couple);

  await press(END);
  await confirmEnding();

  expect(await screen.findByRole("button", { name: START })).toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
});

it("keeps the Meeting going on the safe answer", async () => {
  const { couple, statusNow } = await alexStartedAMeeting();
  await samsPhone(couple);

  await press(END);
  await press("Keep it going");

  expect(screen.queryByTestId("end-meeting")).not.toBeOnTheScreen();
  expect(screen.getByRole("button", { name: END })).toBeOnTheScreen();
  expect(await statusNow()).toBe("in-progress");
});

it("says a recording may be under way, then ends the Meeting once Lovekeep can't tell", async () => {
  const { couple, clock, statusNow, confirmEnding } = await alexIsRecording();
  await samsPhone(couple);
  await press(END);
  await confirmEnding();

  expect(await screen.findByRole("alert")).toHaveTextContent(UNDER_WAY);
  expect(await statusNow()).toBe("in-progress");
  clock.advance(UPLOAD_SLOT_LIFETIME_MS);
  await press("End it");

  expect(await screen.findByRole("button", { name: START })).toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
});

it("shows the recording Lovekeep took when it arrived before the answer", async () => {
  const { couple, api, alex, id, slot, statusNow, confirmEnding } = await alexIsRecording();
  await samsPhone(couple);
  await press(END);
  api.receiveUpload(slot, 48_000);
  await api.confirmUpload(alex, id);
  await confirmEnding();

  expect(await screen.findByText("Lovekeep is working on it")).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: START })).toBeOnTheScreen();
  expect(await statusNow()).toBe("uploaded");
});

it("keeps the question open when Lovekeep can't be reached, and ends the Meeting on another try", async () => {
  const { couple, api, statusNow, confirmEnding } = await alexStartedAMeeting();
  await samsPhone(couple);
  await press(END);
  api.setUnreachable(new Set(["endMeeting"]));
  await confirmEnding();
  expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
  api.setUnreachable(false);
  await press("End it");

  expect(await screen.findByRole("button", { name: START })).toBeOnTheScreen();
  expect(await statusNow()).toBe("ended");
});

it("offers a new Meeting on the phone that started one, on coming back after the partner ended it", async () => {
  const couple = await bothJoined();
  const { api, sam } = couple;
  const { backToLovekeep } = await alexsPhone(couple);
  await press(START);
  await press("Back");
  await screen.findByRole("button", { name: "Agree to recording" });
  const started = api.meetingInProgress("Alex");
  if (!started) throw new Error("Alex started a Meeting");

  await api.endMeeting(sam, started.id);
  await backToLovekeep();

  expect(await screen.findByRole("button", { name: START })).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: END })).not.toBeOnTheScreen();
});
