import { act, fireEvent, screen } from "@testing-library/react-native";
import { makeFakeAppForeground } from "../foreground/fake-app-foreground";
import { initI18n } from "../i18n";
import { alexMakesACode, alexWithSamNotYetJoined, samJoins } from "../test-support/couple";
import { press } from "../test-support/on-screen";
import { renderAppWith } from "../test-support/render-app";

beforeAll(async () => {
  await initI18n("en");
});

const UNREACHABLE = "We couldn't reach Kin. Please try again.";

const alexsPhoneWithTopic = async (text: string) => {
  const couple = await alexWithSamNotYetJoined();
  await samJoins(couple, await alexMakesACode(couple));
  const { api, alex, sam, phoneOf } = couple;
  await api.addTopic(alex, { text, private: false });
  const appForeground = makeFakeAppForeground();
  const open = () => renderAppWith(phoneOf(alex, { appForeground }));
  const backToKin = () => act(async () => appForeground.returnToKin());
  const samAdds = (added: string) => api.addTopic(sam, { text: added, private: false });
  return { api, sam, open, backToKin, samAdds };
};

it("shows a Topic the partner added on coming back to Kin", async () => {
  const { open, backToKin, samAdds } = await alexsPhoneWithTopic("Plan a weekend away");
  await open();
  await screen.findByText("Plan a weekend away");

  await samAdds("Daycare costs");
  expect(screen.queryByText("Daycare costs")).not.toBeOnTheScreen();
  await backToKin();

  expect(await screen.findByText("Daycare costs")).toBeOnTheScreen();
  expect(screen.getByText("Plan a weekend away")).toBeOnTheScreen();
});

it("shows a Topic the partner added on coming back to Home from another screen", async () => {
  const { open, samAdds } = await alexsPhoneWithTopic("Plan a weekend away");
  await open();
  await screen.findByText("Plan a weekend away");
  await press("Schedule");
  await samAdds("Daycare costs");

  await press("Back");

  expect(await screen.findByText("Daycare costs")).toBeOnTheScreen();
});

it("shows a to-do the partner added on coming back to Kin", async () => {
  const { api, sam, open, backToKin } = await alexsPhoneWithTopic("Plan a weekend away");
  api.holdPastMeeting("Alex", new Date("2026-11-14T15:00:00.000Z"));
  await open();
  await screen.findByText("Plan a weekend away");
  const household = await api.getHousehold(sam);
  if (!household.ok) throw new Error(household.error);
  const [owner] = household.value.members;
  if (!owner) throw new Error("A Household has Members");

  await api.addActionItem(sam, { text: "Call the daycare", owner: owner.id, dueOn: null });
  await backToKin();

  expect(await screen.findByText("Call the daycare")).toBeOnTheScreen();
});

it("drops a Topic the partner removed, and keeps what's half typed", async () => {
  const { api, sam, open, backToKin } = await alexsPhoneWithTopic("Plan a weekend away");
  await open();
  await screen.findByText("Plan a weekend away");
  await fireEvent.changeText(screen.getByLabelText("New topic"), "Swim les");

  const listed = await api.listTopics(sam);
  if (!listed.ok) throw new Error(listed.error);
  for (const { id } of listed.value.topics) await api.removeTopic(sam, id);
  await backToKin();

  expect(screen.queryByText("Plan a weekend away")).not.toBeOnTheScreen();
  expect(screen.getByLabelText("New topic")).toHaveDisplayValue("Swim les");
});

it("keeps the Topics as they were, saying nothing, when Kin can't be reached on coming back", async () => {
  const { api, open, backToKin } = await alexsPhoneWithTopic("Plan a weekend away");
  await open();
  await screen.findByText("Plan a weekend away");

  api.setUnreachable(true);
  await backToKin();

  expect(screen.getByText("Plan a weekend away")).toBeOnTheScreen();
  expect(screen.queryByText(UNREACHABLE)).not.toBeOnTheScreen();
});

it("loads Topics that couldn't be loaded at first on coming back, and stops saying so", async () => {
  const { api, open, backToKin } = await alexsPhoneWithTopic("Plan a weekend away");
  api.setUnreachable(new Set(["listTopics"]));
  await open();
  await screen.findByText(UNREACHABLE);
  await backToKin();
  expect(screen.getByText(UNREACHABLE)).toBeOnTheScreen();

  api.setUnreachable(false);
  await backToKin();

  expect(await screen.findByText("Plan a weekend away")).toBeOnTheScreen();
  expect(screen.queryByText(UNREACHABLE)).not.toBeOnTheScreen();
});
