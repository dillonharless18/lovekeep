import { err, HouseholdId, ok } from "@lovekeep/shared";
import { screen, within } from "@testing-library/react-native";
import type { LovekeepApi } from "../api/ports";
import { initI18n } from "../i18n";
import { makeFakeSessionStore } from "../session/fake-session-store";
import { alexMakesACode, alexsPhone, alexWithSamNotYetJoined, bothJoined, samJoins, samsPhone } from "../test-support/couple";
import { answersIn, aSecondPassesOn, press } from "../test-support/on-screen";

beforeAll(async () => {
  await initI18n("en");
});

const LEAVE_BODY =
  "You're signed out on every phone and can't see anything here any more. Alex keeps your name, your topics, your to-dos, and the meetings and dates. Topics you've made private since you last showed your private topics at a meeting are deleted for good. Your email address and your love languages come off your name. If Lovekeep emailed you a calendar invite, the meetings stay on your calendar and Lovekeep keeps that address until the meeting schedule next changes. Then it emails you a cancellation. To come back, you'd need a new code from Alex, who'd have to let you in. If you'd like a copy of your data, export it first.";
const PARTNER_HAS_JOINED =
  "Your partner is in this household now, so you can't delete it for both of you. You can leave it instead.";
const PARTNER_HAS_LEFT =
  "You're now the only one here, so there's nobody to leave this household to. You can delete it instead.";
const HOUSEHOLD_CHANGED =
  "Something changed in your household just then, so your account isn't deleted yet. Please try again.";

const theQuestion = async (asks: string) => within(await screen.findByTestId(asks));

const samOnYourData = async () => {
  const couple = await bothJoined();
  const sessionStore = makeFakeSessionStore(couple.sam);
  await samsPhone(couple, { sessionStore });
  await press("Your data");
  return { ...couple, sessionStore };
};

const alexAloneOnYourData = async () => {
  const couple = await alexWithSamNotYetJoined();
  await alexsPhone(couple);
  await press("Your data");
  await screen.findByRole("button", { name: "Delete account" });
  return couple;
};

it("says exactly what leaving does, offers staying first, and changes nothing when you stay", async () => {
  const { api, sam } = await samOnYourData();
  expect(screen.queryByText("Delete account")).not.toBeOnTheScreen();
  expect(
    await screen.findByText("Leave this household. Alex keeps it, and you lose access to it on every phone."),
  ).toBeOnTheScreen();

  await press("Leave");

  const question = await theQuestion("leave-household");
  expect(question.getByRole("header", { name: "Leave this household?" })).toBeOnTheScreen();
  expect(question.getByText(LEAVE_BODY)).toBeOnTheScreen();
  expect(answersIn(question)).toEqual(["Stay", "Leave"]);
  await press("Stay");
  expect(screen.queryByTestId("leave-household")).not.toBeOnTheScreen();
  expect((await api.getHousehold(sam)).ok).toBe(true);
});

it("signs you out once you confirm, and leaves the household with your partner, who can then delete it", async () => {
  const { alex, sam, api, clock, sessionStore } = await samOnYourData();
  await press("Leave");
  await theQuestion("leave-household");
  await press("Leave");
  expect((await api.getHousehold(sam)).ok).toBe(true);

  aSecondPassesOn(clock);
  await press("Leave");

  expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
  expect(await sessionStore.load()).toBeUndefined();
  const kept = await api.getHousehold(alex);
  expect(kept).toMatchObject(ok({ members: [{ name: "Alex", linked: true }, { name: "Sam", linked: false }] }));
  expect(await api.deleteHousehold(alex)).toEqual(ok(undefined));
});

it("asks about leaving, not deleting, when your partner joined after you opened Your data", async () => {
  const couple = await alexAloneOnYourData();
  await samJoins(couple, await alexMakesACode(couple));

  await press("Delete account");

  expect((await theQuestion("leave-household")).getByRole("header", { name: "Leave this household?" })).toBeOnTheScreen();
  expect(screen.queryByTestId("delete-household")).not.toBeOnTheScreen();
});

it("asks nothing while it can't tell who is in the household", async () => {
  const { api } = await alexAloneOnYourData();
  api.setUnreachable(new Set(["getHousehold"]));

  await press("Delete account");

  expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
  expect(screen.queryByTestId("delete-household")).not.toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Delete account" })).toBeEnabled();
});

it("deletes nothing when your partner joins while you're being asked, and asks about leaving instead", async () => {
  const couple = await alexAloneOnYourData();
  await press("Delete account");
  await theQuestion("delete-household");
  await samJoins(couple, await alexMakesACode(couple));
  aSecondPassesOn(couple.clock);

  await press("Delete everything");

  const question = await theQuestion("leave-household");
  expect(question.getByText(PARTNER_HAS_JOINED)).toBeOnTheScreen();
  await press("Leave");
  for (const person of [couple.alex, couple.sam]) expect((await couple.api.getHousehold(person)).ok).toBe(true);
});

it("says Lovekeep can't be reached when it can't look again at who is here", async () => {
  const couple = await alexAloneOnYourData();
  await press("Delete account");
  await theQuestion("delete-household");
  await samJoins(couple, await alexMakesACode(couple));
  couple.api.setUnreachable(new Set(["getHousehold"]));
  aSecondPassesOn(couple.clock);

  await press("Delete everything");

  expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
  expect(screen.queryByText(PARTNER_HAS_JOINED)).not.toBeOnTheScreen();
});

it("asks about deleting instead when your partner leaves while you're being asked", async () => {
  const { api, alex, sam, clock } = await samOnYourData();
  await press("Leave");
  await theQuestion("leave-household");
  await api.leaveHousehold(alex);
  aSecondPassesOn(clock);

  await press("Leave");

  const question = await theQuestion("delete-household");
  expect(question.getByText(PARTNER_HAS_LEFT)).toBeOnTheScreen();
  expect(answersIn(question)).toEqual(["Cancel", "Delete everything"]);
  expect((await api.getHousehold(sam)).ok).toBe(true);
});

it("gives you a new second to decide when a household set up meanwhile is the one you'd delete", async () => {
  const couple = await alexWithSamNotYetJoined();
  let replaced = false;
  const getHousehold: LovekeepApi["getHousehold"] = async (token) => {
    const found = await couple.api.getHousehold(token);
    return found.ok && replaced ? ok({ ...found.value, id: HouseholdId.parse("00000000-0000-4000-8000-000000000009") }) : found;
  };
  const deleteHousehold: LovekeepApi["deleteHousehold"] = async (token) => {
    if (replaced) return couple.api.deleteHousehold(token);
    replaced = true;
    return err("household-changed");
  };
  await alexsPhone(couple, { api: { ...couple.api, getHousehold, deleteHousehold } });
  await press("Your data");
  await press("Delete account");
  await theQuestion("delete-household");
  aSecondPassesOn(couple.clock);
  await press("Delete everything");
  expect(await screen.findByText(HOUSEHOLD_CHANGED)).toBeOnTheScreen();

  await press("Delete everything");
  expect((await couple.api.getHousehold(couple.alex)).ok).toBe(true);

  aSecondPassesOn(couple.clock);
  await press("Delete everything");
  expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
});

it("sends you to sign in to check when this phone was signed out as you left", async () => {
  const { api, sam, clock } = await samOnYourData();
  await press("Leave");
  await theQuestion("leave-household");
  api.endSession(sam);
  aSecondPassesOn(clock);

  await press("Leave");

  expect(await screen.findByText("This phone is no longer signed in. Sign in again to check whether you've left.")).toBeOnTheScreen();
  await press("Sign in again");
  expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
});
