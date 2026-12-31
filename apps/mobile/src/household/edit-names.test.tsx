import { act, fireEvent, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import { initI18n } from "../i18n";
import {
  alexMakesACode,
  alexsPhone,
  alexWithSamNotYetJoined,
  bothJoined,
  changeOwnDetails,
  samJoins,
  samsPhone,
  type Couple,
} from "../test-support/couple";
import { press } from "../test-support/on-screen";

beforeAll(async () => {
  await initI18n("en");
});

const YOUR_NAME = "Your name";
const PARTNERS_NAME = "Your partner's name";
const PARTNERS_EMAIL = /^Your partner's email/;

const type = async (label: string | RegExp, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);

const membersOf = async ({ api, alex }: Couple) => {
  const household = await api.getHousehold(alex);
  if (!household.ok) throw new Error(household.error);
  return household.value.members;
};

describe("saving names on one phone", () => {
  it("keeps the partner's new name, given on their own phone while this form was open", async () => {
    const couple = await bothJoined();
    await alexsPhone(couple);
    await press("Edit names");
    await screen.findByLabelText(YOUR_NAME);

    await changeOwnDetails(couple.api, couple.sam, { name: "Samantha" });
    await type(YOUR_NAME, "Alexandra");
    await press("Save");

    expect(await screen.findByText("Welcome, Alexandra & Samantha")).toBeOnTheScreen();
    expect(await membersOf(couple)).toMatchObject([{ name: "Alexandra" }, { name: "Samantha" }]);
  });

  it("goes through when the partner joined and changed their email while this form was open", async () => {
    const couple = await alexWithSamNotYetJoined();
    await alexsPhone(couple);
    await press("Edit names");
    await type(PARTNERS_EMAIL, "sam@example.com");
    await press("Save");
    await press("Edit names");
    expect(await screen.findByLabelText(PARTNERS_EMAIL)).toHaveDisplayValue("sam@example.com");

    await samJoins(couple, await alexMakesACode(couple));
    await changeOwnDetails(couple.api, couple.sam, { email: "samantha@example.com" });
    await type(YOUR_NAME, "Alexandra");
    await press("Save");

    expect(await screen.findByText("Welcome, Alexandra & Sam")).toBeOnTheScreen();
    expect(await membersOf(couple)).toMatchObject([{ name: "Alexandra" }, { email: "samantha@example.com" }]);
  });

  it("keeps the name a partner gave on joining, over one saved here earlier with a trailing space", async () => {
    const couple = await alexWithSamNotYetJoined();
    await alexsPhone(couple);
    await press("Edit names");
    await type(PARTNERS_NAME, "Samuel ");
    const saveAnswers = couple.api.holdReplies("updateHousehold");
    await press("Save");
    await act(async () => router.push("/schedule"));
    await act(async () => saveAnswers());
    expect(await membersOf(couple)).toMatchObject([{ name: "Alex" }, { name: "Samuel" }]);

    await samJoins(couple, await alexMakesACode(couple));
    await changeOwnDetails(couple.api, couple.sam, { name: "Samantha" });
    await press("Back");
    expect(await screen.findByLabelText(PARTNERS_NAME)).toHaveDisplayValue("Samuel ");
    await type(YOUR_NAME, "Alexandra");
    await press("Save");

    expect(await screen.findByText("Welcome, Alexandra & Samantha")).toBeOnTheScreen();
  });

  it("goes back Home when nothing was edited", async () => {
    const couple = await bothJoined();
    await samsPhone(couple);

    await press("Edit names");
    await press("Save");

    expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
  });
});

describe("the names form when the Household changes under it", () => {
  it("shows the partner's new name where nothing was typed, and keeps what was", async () => {
    const couple = await bothJoined();
    const { backToLovekeep } = await alexsPhone(couple);
    await changeOwnDetails(couple.api, couple.sam, { name: "Samantha" });
    const homesReloadAnswers = couple.api.holdReplies("getHousehold");
    await backToLovekeep();
    await press("Edit names");
    expect(await screen.findByLabelText(PARTNERS_NAME)).toHaveDisplayValue("Sam");
    await type(YOUR_NAME, "Alexandra");

    await act(async () => homesReloadAnswers());

    expect(screen.getByLabelText(PARTNERS_NAME)).toHaveDisplayValue("Samantha");
    expect(screen.getByLabelText(YOUR_NAME)).toHaveDisplayValue("Alexandra");
  });
});
