import { ok } from "@lovekeep/shared";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { makeFakeSignIn } from "../sign-in/fake-sign-in";
import { alexsPhone, bothJoined } from "../test-support/couple";
import { press } from "../test-support/on-screen";

beforeAll(async () => {
  await initI18n("en");
});

const UNREACHABLE = "We couldn't reach Lovekeep. Please try again.";

const coupleWithTopic = async (text: string) => {
  const couple = await bothJoined();
  const { api, alex, sam } = couple;
  await api.addTopic(alex, { text, private: false });
  const samAdds = (added: string) => api.addTopic(sam, { text: added, private: false });
  const samRewords = async (reworded: string) => {
    const listed = await api.listTopics(sam);
    if (!listed.ok) throw new Error(listed.error);
    for (const { id } of listed.value.topics) await api.updateTopic(sam, id, { text: reworded, private: false });
  };
  return { couple, api, sam, samAdds, samRewords };
};

it("shows a Topic the partner added on coming back to Lovekeep", async () => {
  const { couple, samAdds } = await coupleWithTopic("Plan a weekend away");
  const { backToLovekeep } = await alexsPhone(couple);
  await screen.findByText("Plan a weekend away");

  await samAdds("Daycare costs");
  expect(screen.queryByText("Daycare costs")).not.toBeOnTheScreen();
  await backToLovekeep();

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

it("shows a to-do the partner added on coming back to Lovekeep", async () => {
  const { couple, api, sam } = await coupleWithTopic("Plan a weekend away");
  api.holdPastMeeting("Alex", new Date("2026-11-14T15:00:00.000Z"));
  const { backToLovekeep } = await alexsPhone(couple);
  await screen.findByText("Plan a weekend away");
  const household = await api.getHousehold(sam);
  if (!household.ok) throw new Error(household.error);
  const [owner] = household.value.members;
  if (!owner) throw new Error("A Household has Members");

  await api.addActionItem(sam, { text: "Call the daycare", owner: owner.id, dueOn: null });
  await backToLovekeep();

  expect(await screen.findByText("Call the daycare")).toBeOnTheScreen();
});

it("drops a Topic the partner removed, and keeps what's half typed", async () => {
  const { couple, api, sam } = await coupleWithTopic("Plan a weekend away");
  const { backToLovekeep } = await alexsPhone(couple);
  await screen.findByText("Plan a weekend away");
  await fireEvent.changeText(screen.getByLabelText("New topic"), "Swim les");

  const listed = await api.listTopics(sam);
  if (!listed.ok) throw new Error(listed.error);
  for (const { id } of listed.value.topics) await api.removeTopic(sam, id);
  await backToLovekeep();

  expect(screen.queryByText("Plan a weekend away")).not.toBeOnTheScreen();
  expect(screen.getByLabelText("New topic")).toHaveDisplayValue("Swim les");
});

it("keeps the Topics as they were, saying nothing, when Lovekeep can't be reached on coming back", async () => {
  const { couple, api } = await coupleWithTopic("Plan a weekend away");
  const { backToLovekeep } = await alexsPhone(couple);
  await screen.findByText("Plan a weekend away");

  api.setUnreachable(true);
  await backToLovekeep();

  expect(screen.getByText("Plan a weekend away")).toBeOnTheScreen();
  expect(screen.queryByText(UNREACHABLE)).not.toBeOnTheScreen();
});

it("loads Topics that couldn't be loaded at first on coming back, and stops saying so", async () => {
  const { couple, api } = await coupleWithTopic("Plan a weekend away");
  api.setUnreachable(new Set(["listTopics"]));
  const { backToLovekeep } = await alexsPhone(couple);
  await screen.findByText(UNREACHABLE);
  await backToLovekeep();
  expect(screen.getByText(UNREACHABLE)).toBeOnTheScreen();

  api.setUnreachable(false);
  await backToLovekeep();

  expect(await screen.findByText("Plan a weekend away")).toBeOnTheScreen();
  expect(screen.queryByText(UNREACHABLE)).not.toBeOnTheScreen();
});

it.each([
  ["nothing", false],
  ["only Private", true],
])("keeps the partner's new words when the open editor changed %s", async (_, makesPrivate) => {
  const { couple, api, samRewords } = await coupleWithTopic("Daycare");
  const { backToLovekeep } = await alexsPhone(couple);
  await press("Edit “Daycare”");
  await samRewords("Daycare costs");
  await backToLovekeep();

  await fireEvent(screen.getByRole("switch", { name: "Private" }), "valueChange", makesPrivate);
  await press("Save");

  expect(await screen.findByRole("button", { name: "Edit “Daycare costs”" })).toBeOnTheScreen();
  expect(await api.listTopics(couple.alex)).toMatchObject({
    value: { topics: [{ text: "Daycare costs", private: makesPrivate }] },
  });
});

it("keeps the next person signed in when an earlier person's Topics are answered after their session ended", async () => {
  const { couple, api } = await coupleWithTopic("Plan a weekend away");
  const apple = makeFakeSignIn("apple", { outcomes: [ok({ identityToken: "Sam" })] });
  const { backToLovekeep } = await alexsPhone(couple, { signInWith: { apple } });
  const topicsAnswer = api.holdReplies("listTopics");
  await backToLovekeep();
  api.endSession(couple.alex);
  await press("Your data");
  await press("Sign out");
  await press("Get started");
  await press("Sign in with Apple");
  await screen.findByText("Welcome, Sam & Alex");

  await act(async () => topicsAnswer());

  expect(screen.getByText("Welcome, Sam & Alex")).toBeOnTheScreen();
});

it("keeps a Private Topic added after Consent in its author's inbox only, off Home's count and the Agenda", async () => {
  const couple = await bothJoined();
  const { api, alex, clock } = couple;
  await api.addTopic(alex, { text: "Plan a weekend away", private: true });
  const started = await api.startMeeting(alex);
  if (!started.ok) throw new Error(started.error);
  await api.recordConsent(alex, started.value.id);
  clock.advance(1);
  await api.addTopic(alex, { text: "Feeling stretched at work", private: true });

  await alexsPhone(couple);

  expect(await screen.findByText("Feeling stretched at work")).toBeOnTheScreen();
  expect(await screen.findByText("1 from Alex")).toBeOnTheScreen();
  await press("Agenda");
  expect(await screen.findByRole("header", { name: "This meeting's agenda" })).toBeOnTheScreen();
  expect(screen.getByText("Plan a weekend away")).toBeOnTheScreen();
  expect(screen.queryByText("Feeling stretched at work")).not.toBeOnTheScreen();
});
