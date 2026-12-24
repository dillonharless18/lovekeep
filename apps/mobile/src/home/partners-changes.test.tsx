import { fireEvent, screen } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { press } from "../test-support/on-screen";

beforeAll(async () => {
  await initI18n("en");
});

const UNREACHABLE = "We couldn't reach Kin. Please try again.";

const coupleWithTopic = async (text: string) => {
  const couple = await bothJoined();
  const { api, alex, sam } = couple;
  await api.addTopic(alex, { text, private: false });
  const samAdds = (added: string) => api.addTopic(sam, { text: added, private: false });
  return { couple, api, sam, samAdds };
};

it("shows a Topic the partner added on coming back to Kin", async () => {
  const { couple, samAdds } = await coupleWithTopic("Plan a weekend away");
  const { backToKin } = await alexsPhone(couple);
  await screen.findByText("Plan a weekend away");

  await samAdds("Daycare costs");
  expect(screen.queryByText("Daycare costs")).not.toBeOnTheScreen();
  await backToKin();

  expect(await screen.findByText("Daycare costs")).toBeOnTheScreen();
  expect(screen.getByText("Plan a weekend away")).toBeOnTheScreen();
});

it("shows a Topic the partner added on coming back to Home from another screen", async () => {
  const { couple, samAdds } = await coupleWithTopic("Plan a weekend away");
  await alexsPhone(couple);
  await screen.findByText("Plan a weekend away");
  await press("Schedule");
  await samAdds("Daycare costs");

  await press("Back");

  expect(await screen.findByText("Daycare costs")).toBeOnTheScreen();
});

it("shows a to-do the partner added on coming back to Kin", async () => {
  const { couple, api, sam } = await coupleWithTopic("Plan a weekend away");
  api.holdPastMeeting("Alex", new Date("2026-11-14T15:00:00.000Z"));
  const { backToKin } = await alexsPhone(couple);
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
  const { couple, api, sam } = await coupleWithTopic("Plan a weekend away");
  const { backToKin } = await alexsPhone(couple);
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
  const { couple, api } = await coupleWithTopic("Plan a weekend away");
  const { backToKin } = await alexsPhone(couple);
  await screen.findByText("Plan a weekend away");

  api.setUnreachable(true);
  await backToKin();

  expect(screen.getByText("Plan a weekend away")).toBeOnTheScreen();
  expect(screen.queryByText(UNREACHABLE)).not.toBeOnTheScreen();
});

it("loads Topics that couldn't be loaded at first on coming back, and stops saying so", async () => {
  const { couple, api } = await coupleWithTopic("Plan a weekend away");
  api.setUnreachable(new Set(["listTopics"]));
  const { backToKin } = await alexsPhone(couple);
  await screen.findByText(UNREACHABLE);
  await backToKin();
  expect(screen.getByText(UNREACHABLE)).toBeOnTheScreen();

  api.setUnreachable(false);
  await backToKin();

  expect(await screen.findByText("Plan a weekend away")).toBeOnTheScreen();
  expect(screen.queryByText(UNREACHABLE)).not.toBeOnTheScreen();
});
