import { err } from "@lovekeep/shared";
import { act, fireEvent, screen } from "@testing-library/react-native";
import type { FakeDepsOverrides } from "../fake-deps";
import { makeFakeAppForeground } from "../foreground/fake-app-foreground";
import { initI18n } from "../i18n";
import { makeFakeAudioRecorder } from "../recording/fake-audio-recorder";
import { alexMakesACode, alexSaysItWasSam, alexWithSamNotYetJoined, samJoins, signedIn } from "../test-support/couple";
import { press, secondsPass } from "../test-support/on-screen";
import { startRecordingFromHome } from "../test-support/recording";
import { renderAppWith } from "../test-support/render-app";

beforeAll(async () => {
  await initI18n("en");
});

const WAITING = "Waiting for your partner";
const CODE_NOT_VALID = /^That code doesn't work\./;
const UNREACHABLE = "We couldn't reach Lovekeep. Please try again.";

const OWN_HOUSEHOLD =
  "You already have a household in Lovekeep, and this code hasn't been checked. To join your partner's household, you'd delete yours first, and everything in it goes for good. Before you do, agree with your partner which household to keep.";

const enterCode = async (typed: string) => {
  await fireEvent.changeText(await screen.findByLabelText("Your partner's code"), typed);
  await press("Join");
};

const samOnTheCodeScreen = async (overrides: FakeDepsOverrides = {}) => {
  const couple = await alexWithSamNotYetJoined();
  const joinCode = await alexMakesACode(couple);
  await renderAppWith(couple.phoneOf(couple.sam, overrides));
  await press("I have a code");
  return { ...couple, joinCode };
};

const samWaiting = async (overrides: FakeDepsOverrides = {}) => {
  const couple = await samOnTheCodeScreen(overrides);
  await enterCode(couple.joinCode);
  await screen.findByText(WAITING);
  return couple;
};

it("lets a new person enter a code instead of setting up, and wait until their partner says yes, then lands them on Home", async () => {
  const couple = await samWaiting();
  expect(screen.getByText(/Ask your partner to open Lovekeep and say it was you/)).toBeOnTheScreen();

  await alexSaysItWasSam(couple);
  await secondsPass(5);

  expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
});

it("lands them on Home as soon as they come back to Lovekeep", async () => {
  const appForeground = makeFakeAppForeground();
  const couple = await samWaiting({ appForeground });

  await alexSaysItWasSam(couple);
  await act(async () => appForeground.returnToLovekeep());

  expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
});

it("asks how the join stands every 5 seconds, no sooner", async () => {
  const couple = await samWaiting();
  await secondsPass(5);
  await alexSaysItWasSam(couple);

  await secondsPass(4);
  expect(screen.getByText(WAITING)).toBeOnTheScreen();
  await secondsPass(1);

  expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
});

it("stays on the wait when their partner said yes but the Household can't be loaded, then lands them on Home", async () => {
  const couple = await samWaiting();
  await alexSaysItWasSam(couple);
  couple.api.setUnreachable(new Set(["getHousehold"]));

  await secondsPass(5);
  expect(await screen.findByText("Lovekeep can't be reached just now. It keeps trying.")).toBeOnTheScreen();
  expect(screen.getByText(WAITING)).toBeOnTheScreen();
  couple.api.setUnreachable(false);
  await secondsPass(5);

  expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
});

it("shows no setup form until Lovekeep has said whether someone is waiting", async () => {
  const { api, sam, phoneOf } = await alexWithSamNotYetJoined();
  const progressArrives = api.holdReplies("getJoinProgress");
  await renderAppWith(phoneOf(sam));
  await secondsPass(1);
  expect(screen.queryByLabelText("Your partner's name")).not.toBeOnTheScreen();
  expect(screen.queryByRole("button")).not.toBeOnTheScreen();

  await act(async () => progressArrives());

  expect(await screen.findByLabelText("Your partner's name")).toBeOnTheScreen();
});

it("remembers that someone is waiting after they close Lovekeep", async () => {
  const couple = await alexWithSamNotYetJoined();
  await couple.api.redeemJoinCode(couple.sam, await alexMakesACode(couple));
  await renderAppWith(couple.phoneOf(couple.sam));

  expect(await screen.findByText(WAITING)).toBeOnTheScreen();
});

it("never shows the setup form to someone waiting when Lovekeep can't be reached at first", async () => {
  const couple = await alexWithSamNotYetJoined();
  await couple.api.redeemJoinCode(couple.sam, await alexMakesACode(couple));
  couple.api.setUnreachable(new Set(["getJoinProgress"]));
  await renderAppWith(couple.phoneOf(couple.sam));

  expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
  expect(screen.queryByLabelText("Your partner's name")).not.toBeOnTheScreen();
  couple.api.setUnreachable(false);
  await press("Try again");

  expect(await screen.findByText(WAITING)).toBeOnTheScreen();
});

it("lets them stop waiting, and use the same code again", async () => {
  const { joinCode } = await samWaiting();

  await press("Stop waiting");
  expect(await screen.findByText(/^You've stopped waiting/)).toBeOnTheScreen();
  await enterCode(joinCode);

  expect(await screen.findByText(WAITING)).toBeOnTheScreen();
});

it("lands on Home when the partner says yes just as they stop waiting", async () => {
  const couple = await samWaiting();
  await alexSaysItWasSam(couple);

  await press("Stop waiting");

  expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
});

it("asks for a code again once the partner cancels it, without saying why the wait ended", async () => {
  const { api, alex } = await samWaiting();

  await api.cancelHouseholdInvite(alex);
  await secondsPass(5);

  expect(await screen.findByText(/^You're not waiting any more/)).toBeOnTheScreen();
  expect(screen.getByLabelText("Your partner's code")).toBeOnTheScreen();
});

it("keeps waiting while Lovekeep can't be reached", async () => {
  const { api } = await samWaiting();

  api.setUnreachable(true);
  await secondsPass(5);
  expect(await screen.findByText("Lovekeep can't be reached just now. It keeps trying.")).toBeOnTheScreen();
  api.setUnreachable(false);
  await secondsPass(5);

  expect(screen.queryByText("Lovekeep can't be reached just now. It keeps trying.")).not.toBeOnTheScreen();
  expect(screen.getByText(WAITING)).toBeOnTheScreen();
});

it("stays on the wait when Lovekeep can't say how the join stands after they stop", async () => {
  const { api } = await samWaiting();
  api.setUnreachable(new Set(["getJoinProgress"]));

  await press("Stop waiting");

  expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
  expect(screen.getByText(WAITING)).toBeOnTheScreen();
});

it("never says it's waiting for the partner when the wait is on someone else's code", async () => {
  const { api, sam, joinCode } = await samOnTheCodeScreen();
  const robin = await signedIn(api, "Robin");
  await api.setUpHousehold(robin, {
    yourName: "Robin",
    otherMembers: [{ name: "Sam" }],
    language: "en",
    timeZone: "America/New_York",
  });
  const robins = await api.createHouseholdInvite(robin);
  if (!robins.ok) throw new Error(robins.error);
  await api.redeemJoinCode(sam, robins.value.joinCode);

  await enterCode(joinCode);

  expect(await screen.findByText("You're waiting with another code")).toBeOnTheScreen();
  expect(screen.getByText(/^The code you just entered isn't the one you're waiting with\./)).toBeOnTheScreen();
  await secondsPass(5);
  expect(screen.getByText("You're waiting with another code")).toBeOnTheScreen();
  expect(screen.queryByText(WAITING)).not.toBeOnTheScreen();
});

it("asks how the join stands once, however long the Household takes to load", async () => {
  const couple = await alexWithSamNotYetJoined();
  const joinCode = await alexMakesACode(couple);
  const progressArrives = couple.api.holdReplies("getJoinProgress");
  // Repeated checks change nothing on screen or in Lovekeep, so only the calls show them.
  const checks = jest.spyOn(couple.api, "getJoinProgress");
  await renderAppWith(couple.phoneOf(couple.sam));
  await secondsPass(1);
  await samJoins(couple, joinCode);
  const householdArrives = couple.api.holdReplies("getHousehold");
  progressArrives();

  await secondsPass(2);
  await secondsPass(2);
  expect(checks).toHaveBeenCalledTimes(1);
  householdArrives();

  expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
});

type Kept = Awaited<ReturnType<typeof samOnTheCodeScreen>>;

it.each([
  ["mistyped", async () => "7KQ2M-X9D4T"],
  ["cancelled", async ({ api, alex, joinCode }: Kept) => (await api.cancelHouseholdInvite(alex), joinCode)],
  ["out of date", async ({ clock, joinCode }: Kept) => (clock.advance(7 * 24 * 60 * 60_000), joinCode)],
  [
    "already used",
    async ({ api, joinCode }: Kept) => (await api.redeemJoinCode(await signedIn(api, "Robin"), joinCode), joinCode),
  ],
] as const)("says a code that's %s doesn't work, and takes the next one", async (_, theCode) => {
  const couple = await samOnTheCodeScreen();

  await enterCode(await theCode(couple));
  expect(await screen.findByText(CODE_NOT_VALID)).toBeOnTheScreen();
  await enterCode(await alexMakesACode(couple));

  expect(await screen.findByText(WAITING)).toBeOnTheScreen();
});

it("says a whole pasted message isn't a code, not that Lovekeep can't be reached", async () => {
  const { joinCode } = await samOnTheCodeScreen();

  await enterCode(`Join me on Lovekeep. Get the app, sign in, tap “I have a code” and enter ${joinCode}. It works for a week.`);

  expect(await screen.findByText("That code isn't right. Enter just the code: 10 letters and numbers.")).toBeOnTheScreen();
  expect(screen.queryByText(UNREACHABLE)).not.toBeOnTheScreen();
});

it("says to wait a while after too many tries, never how long", async () => {
  const couple = await alexWithSamNotYetJoined();
  const api = { ...couple.api, redeemJoinCode: async () => err("rate-limited") };
  await renderAppWith(couple.phoneOf(couple.sam, { api }));
  await press("I have a code");

  await enterCode("11111-11111");

  expect(await screen.findByRole("alert")).toHaveTextContent("Lovekeep can't do that just yet. Wait a while, then try again.");
});

it("keeps what was typed when the code is refused", async () => {
  await samOnTheCodeScreen();

  await enterCode("7KQ2M-X9D4T");

  expect(await screen.findByText(CODE_NOT_VALID)).toBeOnTheScreen();
  expect(screen.getByLabelText("Your partner's code")).toHaveDisplayValue("7KQ2M-X9D4T");
});

it("disables its buttons while a code is on its way", async () => {
  const { api, joinCode } = await samOnTheCodeScreen();
  const release = api.holdReplies("redeemJoinCode");

  await enterCode(joinCode);

  for (const name of ["Join", "Set up a new household instead"]) {
    expect(screen.getByRole("button", { name })).toBeDisabled();
  }
  release();
  expect(await screen.findByText(WAITING)).toBeOnTheScreen();
});

it("can't be stopped twice, and doesn't check, while stopping is on its way", async () => {
  const { api } = await samWaiting();
  // A check that overlaps the withdrawal changes nothing on screen or in Lovekeep, so only the calls show it.
  const checks = jest.spyOn(api, "getJoinProgress");
  api.holdReplies("withdrawWaitingJoin");
  await press("Stop waiting");

  await secondsPass(10);

  expect(screen.getByRole("button", { name: "Stop waiting" })).toBeDisabled();
  expect(checks).not.toHaveBeenCalled();
});

it("keeps the names typed at setup while someone looks at entering a code", async () => {
  const { sam, phoneOf } = await alexWithSamNotYetJoined();
  await renderAppWith(phoneOf(sam));
  await fireEvent.changeText(await screen.findByLabelText("Your partner's name"), "Alex");

  await press("I have a code");
  await press("Set up a new household instead");

  expect(await screen.findByLabelText("Your partner's name")).toHaveDisplayValue("Alex");
});

it("goes back to setting up a new Household", async () => {
  await samOnTheCodeScreen();

  await press("Set up a new household instead");

  expect(await screen.findByLabelText("Your partner's name")).toBeOnTheScreen();
});

it("says Lovekeep can't be reached, not the setup form, until Lovekeep can say whether they're waiting, then keeps the typed names", async () => {
  const { api, sam, phoneOf } = await alexWithSamNotYetJoined();
  await renderAppWith(phoneOf(sam));
  await fireEvent.changeText(await screen.findByLabelText("Your partner's name"), "Alex");
  await press("I have a code");
  api.setUnreachable(new Set(["getJoinProgress"]));

  await press("Set up a new household instead");
  expect(await screen.findByText(UNREACHABLE)).toBeOnTheScreen();
  expect(screen.queryByLabelText("Your partner's name")).not.toBeOnTheScreen();
  api.setUnreachable(false);
  await press("Try again");

  expect(await screen.findByLabelText("Your partner's name")).toHaveDisplayValue("Alex");
});

it("keeps the code screen up, its buttons disabled, until Lovekeep says whether they're waiting", async () => {
  const { api } = await samOnTheCodeScreen();
  const progressAnswers = api.holdReplies("getJoinProgress");

  await press("Set up a new household instead");
  expect(screen.getByLabelText("Your partner's code")).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Join" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Set up a new household instead" })).toBeDisabled();
  await act(async () => progressAnswers());

  expect(await screen.findByLabelText("Your partner's name")).toBeOnTheScreen();
});

it("keeps checking after setting up instead finds their Household but can't load it", async () => {
  const couple = await samOnTheCodeScreen();
  await samJoins(couple, couple.joinCode);
  couple.api.setUnreachable(new Set(["getHousehold"]));

  await press("Set up a new household instead");
  expect(await screen.findByRole("button", { name: "Try again" })).toBeOnTheScreen();
  couple.api.setUnreachable(false);
  await secondsPass(5);

  expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
});

it("shows the wait, not the setup form, when their code went through but the answer was lost", async () => {
  const couple = await alexWithSamNotYetJoined();
  const { api, sam, phoneOf } = couple;
  const joinCode = await alexMakesACode(couple);
  const redeemJoinCode: typeof api.redeemJoinCode = async (...code) => {
    await api.redeemJoinCode(...code);
    return err("unreachable");
  };
  await renderAppWith(phoneOf(sam, { api: { ...api, redeemJoinCode } }));
  await press("I have a code");
  await enterCode(joinCode);
  await screen.findByText(UNREACHABLE);

  await press("Set up a new household instead");

  expect(await screen.findByText(WAITING)).toBeOnTheScreen();
  expect(screen.queryByLabelText("Your partner's name")).not.toBeOnTheScreen();
});

describe("someone who turns out to have a Household already", () => {
  it("is told to delete it first when it's their own", async () => {
    const { api, sam, joinCode } = await samOnTheCodeScreen();
    await api.setUpHousehold(sam, {
      yourName: "Sam",
      otherMembers: [{ name: "Alex" }],
      language: "en",
      timeZone: "America/New_York",
    });

    await enterCode(joinCode);

    expect(await screen.findByText(OWN_HOUSEHOLD)).toBeOnTheScreen();
    await press("Go to Home");
    expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
  });

  it("goes straight Home when they're already in their partner's", async () => {
    const couple = await samOnTheCodeScreen();
    await samJoins(couple, couple.joinCode);

    await enterCode(couple.joinCode);

    expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
  });
});

describe("someone who set up their own Household and then gets their partner's code", () => {
  const samWithTheirOwnHousehold = async (overrides: FakeDepsOverrides = {}) => {
    const couple = await alexWithSamNotYetJoined();
    await couple.api.setUpHousehold(couple.sam, {
      yourName: "Sam",
      otherMembers: [{ name: "Alex" }],
      language: "en",
      timeZone: "America/New_York",
    });
    const app = await renderAppWith(couple.phoneOf(couple.sam, overrides));
    await press("Invite your partner");
    return { ...couple, app };
  };

  const enterTheirOwnCode = async () => {
    await press("Get a code");
    const ownCode = "11111-11111";
    await screen.findByText(ownCode);
    await press("I have a code");
    await enterCode(ownCode);
    expect(await screen.findByText("You're already in this household.")).toBeOnTheScreen();
  };

  it("is told to delete theirs first, and led to where that's done", async () => {
    const couple = await samWithTheirOwnHousehold();
    const joinCode = await alexMakesACode(couple);
    await press("I have a code");
    expect(screen.queryByRole("button", { name: "Set up a new household instead" })).not.toBeOnTheScreen();
    await enterCode(joinCode);

    expect(await screen.findByText(OWN_HOUSEHOLD)).toBeOnTheScreen();
    await press("Your data");

    expect(await screen.findByRole("button", { name: "Delete account" })).toBeOnTheScreen();
  });

  it("lands on Home, not where it's deleted, when the partner has joined theirs since", async () => {
    const couple = await samWithTheirOwnHousehold();
    const { api, sam } = couple;
    const alexsCode = await alexMakesACode(couple);
    await press("I have a code");
    await enterCode(alexsCode);
    await screen.findByText(OWN_HOUSEHOLD);
    const robin = await signedIn(api, "Robin");
    await samJoins({ ...couple, alex: sam, sam: robin }, await alexMakesACode({ ...couple, alex: sam }));
    const release = api.holdReplies("getHousehold");

    await press("Your data");
    for (const name of ["Go to Home", "Your data"]) expect(screen.getByRole("button", { name })).toBeDisabled();
    release();

    expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Delete account" })).not.toBeOnTheScreen();
  });

  it("isn't taken to Your data by an answer that comes after they've gone back", async () => {
    const couple = await samWithTheirOwnHousehold();
    const joinCode = await alexMakesACode(couple);
    await press("I have a code");
    await enterCode(joinCode);
    await screen.findByText(OWN_HOUSEHOLD);
    const release = couple.api.holdReplies("getHousehold");
    await press("Your data");
    await press("Back");
    await screen.findByRole("button", { name: "Get a code" });

    await act(async () => release());
    await secondsPass(1);

    expect(screen.queryByRole("button", { name: "Delete account" })).not.toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Get a code" })).toBeOnTheScreen();
  });

  it("is told they're already in it, never to delete it, when the code is their own", async () => {
    await samWithTheirOwnHousehold();
    await enterTheirOwnCode();

    expect(screen.queryByText(OWN_HOUSEHOLD)).not.toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Your data" })).not.toBeOnTheScreen();
    await press("Go to Home");

    expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
  });

  it("doesn't open Home over a recording under way when the answer comes after they've gone back", async () => {
    const audioRecorder = makeFakeAudioRecorder();
    const { api, app } = await samWithTheirOwnHousehold({ audioRecorder });
    await enterTheirOwnCode();
    const release = api.holdReplies("getHousehold");
    await press("Go to Home");
    await press("Back");
    await screen.findByText("11111-11111");
    await press("Back");
    await startRecordingFromHome();

    await act(async () => release());
    await secondsPass(1);

    expect(app.getPathname()).toBe("/record");
    expect(audioRecorder.isRecording()).toBe(true);
  });
});
