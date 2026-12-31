import { err, MemberId, ok } from "@lovekeep/shared";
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
import { renderAppWith } from "../test-support/render-app";

beforeAll(async () => {
  await initI18n("en");
});

const pick = async (name: string) => fireEvent.press(await screen.findByRole("radio", { name }));

const robin = { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Robin", loveLanguages: [], linked: false, you: false };
const selected = () => screen.queryAllByRole("radio", { selected: true });

const alexOpensSamsByLink = async (couple: Couple) => {
  const household = await couple.api.getHousehold(couple.sam);
  const samsId = household.ok && household.value.members.find(({ you }) => you)?.id;
  const phone = await alexsPhone(couple);
  await act(() => router.push(`/choose-love-languages?memberId=${samsId}`));
  await screen.findByRole("header", { name: "Sam's love languages" });
  return phone;
};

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
    await press("Clear what you've picked");
    await press("Save");

    expect(await screen.findByRole("button", { name: "Alex: Not set yet" })).toBeOnTheScreen();
    expect(await loveLanguagesSeenBy(couple, couple.alex)).toEqual([[], []]);
  });

  it("leads home after a save when a link opened Lovekeep on the picker", async () => {
    const couple = await bothJoined();
    await renderAppWith(couple.phoneOf(couple.alex), { openedAt: "/choose-love-languages" });
    await pick("Quality time as first");

    await press("Save");

    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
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

    await alexOpensSamsByLink(couple);

    expect(screen.getByText("Quality time")).toBeOnTheScreen();
    expect(screen.getByText("Only Sam can change these.")).toBeOnTheScreen();
    expect(screen.queryByRole("radio")).not.toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeOnTheScreen();
  });
});

describe("a partner who leaves while theirs is open", () => {
  it("gets an empty picker in place of what only they could change, and a save doesn't bring theirs back", async () => {
    const couple = await bothJoined();
    await choosesLoveLanguages(couple, couple.sam, ["quality-time", "acts-of-service"]);
    const { backToLovekeep } = await alexOpensSamsByLink(couple);

    await couple.api.leaveHousehold(couple.sam);
    await backToLovekeep();

    expect(await screen.findByRole("radio", { name: "Quality time as first" })).toBeOnTheScreen();
    expect(selected()).toEqual([]);
    await press("Save");
    expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
    expect(await loveLanguagesSeenBy(couple, couple.alex)).toEqual([[], []]);
  });

  it.each([
    ["nothing was picked", async () => {}],
    ["a new first was picked over theirs", () => pick("Physical touch as first")],
  ])("gets an empty picker after joining and leaving unseen, when %s", async (_, pickSomething) => {
    const couple = await alexWithSamNotYetJoined();
    const joinCode = await alexMakesACode(couple);
    await choosesLoveLanguages(couple, couple.alex, ["quality-time", "acts-of-service"], "partners");
    const { backToLovekeep } = await alexOpens(couple, "Sam: Quality time, then Acts of service");
    await screen.findByRole("radio", { name: "Quality time as first" });
    await pickSomething();

    await samJoins(couple, joinCode);
    await couple.api.leaveHousehold(couple.sam);
    await backToLovekeep();

    expect(selected()).toEqual([]);
    await press("Save");
    expect(await screen.findByRole("button", { name: "Sam: Not set yet" })).toBeOnTheScreen();
    expect(await loveLanguagesSeenBy(couple, couple.alex)).toEqual([[], []]);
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
    ["with a first picked", () => pick("Quality time as first")],
    ["with nothing picked", async () => {}],
  ])("stops saying Lovekeep couldn't be reached once the partner joins, and starts afresh after they leave, %s", async (_, pickSomething) => {
    const couple = await alexWithSamNotYetJoined();
    const joinCode = await alexMakesACode(couple);
    const { backToLovekeep } = await alexOpens(couple, "Sam: Not set yet");
    await screen.findByRole("radio", { name: "Quality time as first" });
    await pickSomething();
    couple.api.setUnreachable(new Set(["setLoveLanguages"]));
    await press("Save");
    expect(await screen.findByRole("alert")).toBeOnTheScreen();

    await samJoins(couple, joinCode);
    await backToLovekeep();

    expect(await screen.findByText("Only Sam can change these.")).toBeOnTheScreen();
    expect(screen.queryByRole("alert")).not.toBeOnTheScreen();

    await couple.api.leaveHousehold(couple.sam);
    await backToLovekeep();

    expect(await screen.findByRole("radio", { name: "Quality time as first" })).toBeOnTheScreen();
    expect(selected()).toEqual([]);
    expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  });

  it("says that person is gone, and doesn't make their picks yours", async () => {
    const couple = await alexWithSamNotYetJoined();
    let samIsGone = false;
    const getHousehold: LovekeepApi["getHousehold"] = async (token) => {
      const answer = await couple.api.getHousehold(token);
      if (!answer.ok || !samIsGone) return answer;
      return ok({ ...answer.value, members: answer.value.members.map((member) => (member.you ? member : robin)) });
    };
    const setLoveLanguages: LovekeepApi["setLoveLanguages"] = async () => err("member-not-in-household");
    await alexOpens(couple, "Sam: Not set yet", { api: { ...couple.api, getHousehold, setLoveLanguages } });
    await pick("Quality time as first");
    samIsGone = true;

    await press("Save");

    expect(await screen.findByRole("alert")).toHaveTextContent("That person is no longer in your household, so this wasn't saved.");
    expect(screen.getByRole("header", { name: "Your love languages" })).toBeOnTheScreen();
    expect(selected()).toEqual([]);
  });

  it("says the Household changed, keeps what you picked, and saves it when asked again", async () => {
    const couple = await bothJoined();
    await alexOpens(couple, "Alex: Not set yet");
    await pick("Quality time as first");
    couple.api.changeHouseholdDuringNextLoveLanguages();

    await press("Save");
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Your household changed just then/);
    expect(screen.getByRole("radio", { name: "Quality time as first" })).toBeSelected();
    await press("Save");

    expect(await screen.findByRole("button", { name: "Alex: Quality time" })).toBeOnTheScreen();
  });

  it.each([
    ["household-not-set-up", "Your household changed just then, so this wasn't saved. Look again, then save if it's still right."],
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
