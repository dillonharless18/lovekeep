import { err } from "@lovekeep/shared";
import { act, fireEvent, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import type { LovekeepApi } from "../api/ports";
import type { FakeDepsOverrides } from "../fake-deps";
import { initI18n } from "../i18n";
import {
  alexMakesACode,
  alexsPhone,
  alexWithSamNotYetJoined,
  bothJoined,
  choosesLoveLanguages,
  loveLanguagesSeenBy,
  samJoins,
  type Couple,
} from "../test-support/couple";
import { press } from "../test-support/on-screen";

beforeAll(async () => {
  await initI18n("en");
});

const pick = async (name: string) => fireEvent.press(await screen.findByRole("radio", { name }));

const alexOpens = async (couple: Couple, row: string, overrides: FakeDepsOverrides = {}) => {
  const phone = await alexsPhone(couple, overrides);
  await press("Edit names");
  await press(row);
  return phone;
};

describe("choosing your own Love languages", () => {
  it("saves a first and a second, and shows them back on the Household screen", async () => {
    const couple = await bothJoined();
    await alexOpens(couple, "Alex: Not set yet");
    expect(await screen.findByRole("header", { name: "Your love languages" })).toBeOnTheScreen();
    expect(screen.queryByRole("header", { name: "Second (optional)" })).not.toBeOnTheScreen();

    await pick("Quality time as first");
    expect(screen.getByRole("radio", { name: "Quality time as first" })).toBeSelected();
    expect(screen.queryByRole("radio", { name: "Quality time as second" })).not.toBeOnTheScreen();
    await pick("Acts of service as second");
    await press("Save");

    expect(await screen.findByRole("button", { name: "Alex: Quality time, then Acts of service" })).toBeOnTheScreen();
    expect(await loveLanguagesSeenBy(couple, couple.sam)).toEqual([["quality-time", "acts-of-service"], []]);
  });

  it("starts from what's set, and can drop the second or clear both", async () => {
    const couple = await bothJoined();
    await choosesLoveLanguages(couple, couple.alex, ["quality-time", "acts-of-service"]);
    await alexOpens(couple, "Alex: Quality time, then Acts of service");

    await pick("No second");
    await press("Save");
    await press("Alex: Quality time");
    expect(await loveLanguagesSeenBy(couple, couple.alex)).toEqual([["quality-time"], []]);
    await press("Clear");
    await press("Save");

    expect(await screen.findByRole("button", { name: "Alex: Not set yet" })).toBeOnTheScreen();
    expect(await loveLanguagesSeenBy(couple, couple.alex)).toEqual([[], []]);
  });

  it("keeps what you picked while you read what each one means", async () => {
    await alexOpens(await bothJoined(), "Alex: Not set yet");
    await pick("Receiving gifts as first");

    await press("What each one means");
    await screen.findByRole("header", { name: "What each love language means" });
    await press("Back");

    expect(await screen.findByRole("radio", { name: "Receiving gifts as first" })).toBeSelected();
  });

  it("leaves you where you went when a save you walked away from goes through", async () => {
    const couple = await bothJoined();
    await alexOpens(couple, "Alex: Not set yet");
    await pick("Quality time as first");
    const release = couple.api.holdReplies("setLoveLanguages");
    await press("Save");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await press("What each one means");
    await screen.findByRole("header", { name: "What each love language means" });

    release();

    expect(await screen.findByText("Your first")).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "What each love language means" })).toBeOnTheScreen();
  });
});

describe("a partner's Love languages", () => {
  it("can be set for them until they join", async () => {
    const couple = await alexWithSamNotYetJoined();
    await alexOpens(couple, "Sam: Not set yet");
    expect(await screen.findByRole("header", { name: "Sam's love languages" })).toBeOnTheScreen();
    expect(screen.getByText(/^Pick for Sam until they join/)).toBeOnTheScreen();

    await pick("Physical touch as first");
    await press("Save");

    expect(await screen.findByRole("button", { name: "Sam: Physical touch" })).toBeOnTheScreen();
    expect(await loveLanguagesSeenBy(couple, couple.alex)).toEqual([[], ["physical-touch"]]);
  });

  it("can only be read once they've joined, even where they'd be picked", async () => {
    const couple = await bothJoined();
    await choosesLoveLanguages(couple, couple.sam, ["quality-time"]);
    const household = await couple.api.getHousehold(couple.sam);
    const samsId = household.ok && household.value.members.find(({ you }) => you)?.id;
    await alexsPhone(couple);

    await act(() => router.push(`/choose-love-languages?memberId=${samsId}`));

    expect(await screen.findByRole("header", { name: "Sam's love languages" })).toBeOnTheScreen();
    expect(screen.getByText("Quality time")).toBeOnTheScreen();
    expect(screen.getByText("Only Sam can change these.")).toBeOnTheScreen();
    expect(screen.queryByRole("radio")).not.toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeOnTheScreen();
  });
});

describe("a save that fails", () => {
  it("says the partner has joined meanwhile, and shows theirs instead of the picker", async () => {
    const couple = await alexWithSamNotYetJoined();
    await alexOpens(couple, "Sam: Not set yet");
    await pick("Quality time as first");
    await samJoins(couple, await alexMakesACode(couple));
    await choosesLoveLanguages(couple, couple.sam, ["receiving-gifts"]);

    await press("Save");

    expect(await screen.findByRole("alert")).toHaveTextContent("Sam has joined Lovekeep, so only they can change these now. Nothing was saved.");
    expect(screen.getByText("Receiving gifts")).toBeOnTheScreen();
    expect(screen.queryByRole("radio")).not.toBeOnTheScreen();
    expect(await loveLanguagesSeenBy(couple, couple.sam)).toEqual([[], ["receiving-gifts"]]);
  });

  it("keeps what you picked when Lovekeep can't be reached, so you can save again", async () => {
    const couple = await bothJoined();
    await alexOpens(couple, "Alex: Not set yet");
    await pick("Quality time as first");
    couple.api.setUnreachable(new Set(["setLoveLanguages"]));
    await press("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");

    couple.api.setUnreachable(false);
    await press("Save");

    expect(await screen.findByRole("button", { name: "Alex: Quality time" })).toBeOnTheScreen();
  });

  it.each([
    ["household-changed", "Your household changed just then, so this wasn't saved. Look again, then save if it's still right."],
    ["household-not-set-up", "Your household changed just then, so this wasn't saved. Look again, then save if it's still right."],
    ["member-not-in-household", "That person is no longer in your household, so this wasn't saved."],
    ["rate-limited", "You've changed a few things just now, so this wasn't saved. Wait a minute, then try again."],
  ] as const)("explains %s, and keeps what you picked", async (error, message) => {
    const couple = await bothJoined();
    const setLoveLanguages: LovekeepApi["setLoveLanguages"] = async () => err(error);
    await alexOpens(couple, "Alex: Not set yet", { api: { ...couple.api, setLoveLanguages } });
    await pick("Quality time as first");

    await press("Save");

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("radio", { name: "Quality time as first" })).toBeSelected();
  });
});
