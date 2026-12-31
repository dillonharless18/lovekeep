import { PhoneId } from "@lovekeep/shared";
import { act, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { initI18n } from "../i18n";
import { makeFakeAudioRecorder } from "../recording/fake-audio-recorder";
import { alexsPhone, bothJoined, samsPhone } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { everyoneAgrees } from "../test-support/recording";
import { renderAppWith } from "../test-support/render-app";

beforeAll(async () => {
  await initI18n("en");
});

const ON_ALEXS_PHONE = "Your meeting is in progress on Alex's phone.";
const ON_YOUR_OTHER_DEVICE = "Your meeting is in progress on your other device. To record on this one, end it and start again.";
const ALEXS_TABLET = PhoneId.parse("a2000000-0000-4000-8000-000000000002");
const START = "Start a meeting now";

const coupleWithAStarter = async () => {
  const couple = await bothJoined();
  const alexStarts = async () => {
    const started = await couple.api.startMeeting(couple.alex);
    if (!started.ok) throw new Error(started.error);
    return started.value.id;
  };
  return { couple, alexStarts };
};

const expectNothingToStartOrRecord = () => {
  for (const name of [START, "Agree to recording", "Record the meeting", "Start recording"]) {
    expect(screen.queryByRole("button", { name })).not.toBeOnTheScreen();
  }
};

it.each(["before", "after"])("tells the partner on Home whose phone the Meeting is on %s Consent, and lets them end it", async (when) => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const id = await alexStarts();
  if (when === "after") await couple.api.recordConsent(couple.alex, id);

  await samsPhone(couple);

  expect(await screen.findByText(ON_ALEXS_PHONE)).toBeOnTheScreen();
  expectNothingToStartOrRecord();
  await press("End this meeting");
  couple.clock.advance(1000);
  await press("End it");
  expect(await screen.findByRole("button", { name: START })).toBeOnTheScreen();
});

it("lets the partner show their own private topics from their phone, until the Meeting is over", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const worry = await couple.api.addTopic(couple.sam, { text: "Feeling stretched at work", private: true });
  if (!worry.ok) throw new Error(worry.error);
  const id = await alexStarts();
  await couple.api.recordConsent(couple.alex, id);
  const alexSees = async () => {
    const listed = await couple.api.listTopics(couple.alex);
    return listed.ok ? listed.value.topics.map(({ text }) => text) : [];
  };
  await samsPhone(couple);
  expect(await screen.findByText("Your private topics show to Alex only once you choose to show them, here on your own phone.")).toBeOnTheScreen();
  expect(await alexSees()).toEqual([]);

  await press("Show my private topics to Alex");

  expect(
    await screen.findByText(
      "Your private topics now show to Alex. Any you make private from now on stay hidden until you show them again.",
    ),
  ).toBeOnTheScreen();
  expect(await alexSees()).toEqual(["Feeling stretched at work"]);
});

it("doesn't offer to show private topics to a partner who has left during the Meeting they started", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  await alexStarts();
  const left = await couple.api.leaveHousehold(couple.alex);
  if (!left.ok) throw new Error(left.error);

  await samsPhone(couple);

  expect(await screen.findByText(ON_ALEXS_PHONE)).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Show my private topics to Alex" })).not.toBeOnTheScreen();
});

it("says nothing new was shown when the Meeting ended before the partner's tap", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const id = await alexStarts();
  await samsPhone(couple);
  await screen.findByText(ON_ALEXS_PHONE);
  await couple.api.endMeeting(couple.alex, id);

  await press("Show my private topics to Alex");

  expect(
    await screen.findByText("This meeting is over, so nothing new was shown. You can show your private topics at your next meeting."),
  ).toBeOnTheScreen();
});

it("tells a partner who taps Start before Home knew, starting nothing, and offers Start again once that Meeting is over", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const { backToLovekeep } = await samsPhone(couple);
  const id = await alexStarts();

  await press(START);

  expect(await screen.findByText(ON_ALEXS_PHONE)).toBeOnTheScreen();
  expectNothingToStartOrRecord();
  expect(couple.api.meetingInProgress("Sam")?.id).toBe(id);
  await couple.api.endMeeting(couple.alex, id);
  await backToLovekeep();
  expect(await screen.findByRole("button", { name: START })).toBeOnTheScreen();
  expect(screen.queryByText(ON_ALEXS_PHONE)).not.toBeOnTheScreen();
});

it("still says so when the Agenda can't be loaded after a refused Start, until coming back", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const { backToLovekeep } = await samsPhone(couple);
  const id = await alexStarts();
  couple.api.setUnreachable(new Set(["getAgenda"]));

  await press(START);

  expect(await screen.findByText(ON_ALEXS_PHONE)).toBeOnTheScreen();
  await couple.api.endMeeting(couple.alex, id);
  await backToLovekeep();
  expect(screen.queryByText(ON_ALEXS_PHONE)).not.toBeOnTheScreen();
});

it("leaves the phone that started it free to go on", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  await alexStarts();

  await alexsPhone(couple);

  expect(await screen.findByRole("button", { name: "Agree to recording" })).toBeOnTheScreen();
  expect(screen.queryByText(ON_YOUR_OTHER_DEVICE)).not.toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Show my private topics to Sam" })).not.toBeOnTheScreen();
});

it.each(["before", "after"])("asks the holder to end the Meeting for both, %s Consent, with no word of another phone", async (when) => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const id = await alexStarts();
  if (when === "after") await couple.api.recordConsent(couple.alex, id);
  await alexsPhone(couple);

  await press("End this meeting");

  expect(await screen.findByText("End this meeting for both of you? You can start a new one from home.")).toBeOnTheScreen();
});

it("records nothing when the partner ended the Meeting and started another since the Record screen opened", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const id = await alexStarts();
  await couple.api.recordConsent(couple.alex, id);
  const audioRecorder = makeFakeAudioRecorder();
  await renderAppWith(couple.phoneOf(couple.alex, { useAudioRecorder: () => audioRecorder }), { openedAt: `/record?meeting=${id}` });
  await screen.findByRole("button", { name: "Start recording" });
  await couple.api.endMeeting(couple.sam, id);
  await couple.api.startMeeting(couple.sam);

  await press("Start recording");

  expect(await screen.findByText("This meeting is already over. Start a new one from home.")).toBeOnTheScreen();
  expect(audioRecorder.isRecording()).toBe(false);
  expectNothingToStartOrRecord();
});

it("keeps the partner from agreeing on the Consent screen, and says where the Meeting is", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const id = await alexStarts();
  await renderAppWith(couple.phoneOf(couple.sam), { openedAt: `/consent?meeting=${id}` });
  await everyoneAgrees();

  expect(await screen.findByText(ON_ALEXS_PHONE)).toBeOnTheScreen();
  expect(couple.api.meetingInProgress("Alex")?.consent).toBeNull();
});

it.each(["before", "after"])("says so on the partner's Record screen %s Consent, with only Home to go to", async (when) => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const id = await alexStarts();
  if (when === "after") await couple.api.recordConsent(couple.alex, id);

  await renderAppWith(couple.phoneOf(couple.sam), { openedAt: `/record?meeting=${id}` });

  expect(await screen.findByText(ON_ALEXS_PHONE)).toBeOnTheScreen();
  expectNothingToStartOrRecord();
  expect(screen.getByRole("button", { name: "Back to home" })).toBeOnTheScreen();
});

it("says so on an Agenda left open once Lovekeep comes back to the front, and keeps the Agenda when Lovekeep can't be reached", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const { backToLovekeep } = await samsPhone(couple);
  await act(() => router.push("/agenda"));
  await screen.findByText("Next meeting's agenda");
  await alexStarts();

  await backToLovekeep();

  expect(await screen.findByText(ON_ALEXS_PHONE)).toBeOnTheScreen();
  expect(screen.getByText("This meeting's agenda")).toBeOnTheScreen();
  couple.api.setUnreachable(true);
  await backToLovekeep();
  expect(screen.getByText("This meeting's agenda")).toBeOnTheScreen();
});

it.each(["before", "after"])("tells the Member on their other device %s Consent, and lets them end it there", async (when) => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const id = await alexStarts();
  if (when === "after") await couple.api.recordConsent(couple.alex, id);

  await alexsPhone(couple, { api: couple.api.onPhone(ALEXS_TABLET) });

  expect(await screen.findByText(ON_YOUR_OTHER_DEVICE)).toBeOnTheScreen();
  expectNothingToStartOrRecord();
  await press("End this meeting");
  expect(screen.getByText("End this meeting? This won't stop a recording on your other device.")).toBeOnTheScreen();
  couple.clock.advance(1000);
  await press("End it");
  expect(await screen.findByRole("button", { name: START })).toBeOnTheScreen();
});

it("tells the Member who taps Start on their other device before Home knew", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  await alexsPhone(couple, { api: couple.api.onPhone(ALEXS_TABLET) });
  const id = await alexStarts();
  couple.api.setUnreachable(new Set(["getAgenda"]));

  await press(START);

  expect(await screen.findByText(ON_YOUR_OTHER_DEVICE)).toBeOnTheScreen();
  expect(couple.api.meetingInProgress("Alex")?.id).toBe(id);
});

it("says so on the Record screen of the Member's other device, with only Home to go to", async () => {
  const { couple, alexStarts } = await coupleWithAStarter();
  const id = await alexStarts();
  await couple.api.recordConsent(couple.alex, id);

  await renderAppWith(couple.phoneOf(couple.alex, { api: couple.api.onPhone(ALEXS_TABLET) }), { openedAt: `/record?meeting=${id}` });

  expect(await screen.findByText(ON_YOUR_OTHER_DEVICE)).toBeOnTheScreen();
  expectNothingToStartOrRecord();
});
