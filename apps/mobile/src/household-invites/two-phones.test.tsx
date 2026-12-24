import { fireEvent, screen } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { alexWithSamNotYetJoined } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { renderAppWith } from "../test-support/render-app";
import { makeFakeJoinCodeSharer } from "./fake-join-code-sharer";

beforeAll(async () => {
  await initI18n("en");
});

const addTopic = async (text: string) => {
  await fireEvent.changeText(await screen.findByLabelText("New topic"), text);
  await press("Add");
  expect(await screen.findByText(text)).toBeOnTheScreen();
};

it("one partner invites, the other joins, and both see the same Topics", async () => {
  const { alex, sam, clock, phoneOf } = await alexWithSamNotYetJoined();
  const joinCodeSharer = makeFakeJoinCodeSharer();
  const onAlexsPhone = () => renderAppWith(phoneOf(alex, { joinCodeSharer }));
  const onSamsPhone = () => renderAppWith(phoneOf(sam));

  await onAlexsPhone();
  await addTopic("Plan a weekend away");
  await press("Invite your partner");
  await press("Get a code");
  await press("Share the code");
  await screen.unmount();

  const [, sharedCode = ""] = /enter (\S+)\./.exec(joinCodeSharer.shared().join()) ?? [];
  await onSamsPhone();
  await press("I have a code");
  await fireEvent.changeText(await screen.findByLabelText("Your partner's code"), sharedCode.toLowerCase());
  await press("Join");
  expect(await screen.findByText("Waiting for your partner")).toBeOnTheScreen();
  await screen.unmount();

  await onAlexsPhone();
  await press("See if it was your partner");
  await screen.findByText("Someone just used your code. Was that your partner?");
  clock.advance(1000);
  await press("Yes, let them in");
  expect(await screen.findByText(/^Sam has joined/)).toBeOnTheScreen();
  await screen.unmount();

  await onSamsPhone();
  expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
  expect(await screen.findByText("Plan a weekend away")).toBeOnTheScreen();
  await addTopic("Daycare costs");
  await screen.unmount();

  await onAlexsPhone();
  expect(await screen.findByText("Daycare costs")).toBeOnTheScreen();
  expect(screen.getByText("Plan a weekend away")).toBeOnTheScreen();
});
