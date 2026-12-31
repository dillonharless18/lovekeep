import { err } from "@lovekeep/shared";
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import type { FakeDepsOverrides } from "../fake-deps";
import { makeFakeAppForeground } from "../foreground/fake-app-foreground";
import { initI18n } from "../i18n";
import { makeFakeSessionStore } from "../session/fake-session-store";
import { alexMakesACode, alexSaysItWasSam, alexWithSamNotYetJoined, samJoins, signedIn, type Couple } from "../test-support/couple";
import { press, secondsPass } from "../test-support/on-screen";
import { renderAppWith } from "../test-support/render-app";
import { makeFakeJoinCodeSharer } from "./fake-join-code-sharer";

beforeAll(async () => {
  await initI18n("en");
});

const FIRST_CODE = "11111-11111";
const SECOND_CODE = "22222-22222";
const SAM_HAS_JOINED = "Sam has joined. You now share everything in Lovekeep. Each private topic stays hidden until its author shows it, from their own phone, at a meeting after they make it private.";
const CODE_ENDED = "That code has stopped working. You can make a new one.";
const WORKS_UNTIL = "Saturday, November 28 at 10:00 AM";

const invitingFromHome = async (couple: Couple, overrides: FakeDepsOverrides = {}) => {
  const joinCodeSharer = makeFakeJoinCodeSharer();
  const app = await renderAppWith(couple.phoneOf(couple.alex, { joinCodeSharer, ...overrides }));
  await press("Invite your partner");
  return { app, joinCodeSharer };
};

const withACodeOnScreen = async (overrides: FakeDepsOverrides = {}) => {
  const couple = await alexWithSamNotYetJoined();
  const phone = await invitingFromHome(couple, overrides);
  await press("Get a code");
  await screen.findByText(FIRST_CODE);
  return { ...couple, ...phone };
};

const answer = async (question: string, name: string, clock: { readonly advance: (ms: number) => void }) => {
  clock.advance(1000);
  await fireEvent.press(within(screen.getByTestId(question)).getByRole("button", { name }));
};

it("shows a new code and until when it works, and shares it from the phone's share sheet", async () => {
  const { joinCodeSharer } = await withACodeOnScreen();

  expect(screen.getByLabelText("1 1 1 1 1, 1 1 1 1 1")).toHaveTextContent(FIRST_CODE);
  expect(screen.getByText(`It works once, until ${WORKS_UNTIL}.`)).toBeOnTheScreen();
  expect(
    screen.getByText(
      "Sam can join you from their own phone. They'll see what you've put in Lovekeep so far, past meetings included. Each private topic stays hidden until its author shows it, from their own phone, at a meeting after they make it private.",
    ),
  ).toBeOnTheScreen();
  expect(screen.getByText("Lovekeep shows this code only now, so share it before you leave this screen.")).toBeOnTheScreen();
  await press("Share the code");

  expect(joinCodeSharer.shared()).toEqual([
    `Join me on Lovekeep. Get the app, sign in, tap “I have a code” and enter ${FIRST_CODE}. It works until ${WORKS_UNTIL}.`,
  ]);
});

it("says so when the phone can't share, with the code still there to read out", async () => {
  await withACodeOnScreen({ joinCodeSharer: makeFakeJoinCodeSharer({ available: false }) });
  await press("Share the code");

  expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't share the code/);
  expect(screen.getByText(FIRST_CODE)).toBeOnTheScreen();
});

it("cancels the code only after asking, safe answer first", async () => {
  const { api, alex, clock } = await withACodeOnScreen();

  await press("Cancel the code");
  const answers = within(screen.getByTestId("cancel-join-code")).getAllByRole("button");
  expect(answers.map((button) => button.props.accessibilityLabel)).toEqual(["Keep this code", "Cancel it"]);
  await answer("cancel-join-code", "Keep this code", clock);
  expect((await api.getHouseholdInvite(alex)).ok).toBe(true);

  await press("Cancel the code");
  await answer("cancel-join-code", "Cancel it", clock);

  expect(await screen.findByText("Your code is cancelled. Nobody can join with it.")).toBeOnTheScreen();
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  expect(screen.queryByText(FIRST_CODE)).not.toBeOnTheScreen();
  expect((await api.getHouseholdInvite(alex)).ok).toBe(false);
  expect(screen.getByRole("button", { name: "Get a code" })).toBeEnabled();
});

it("makes a new code only after saying the old one stops working", async () => {
  const { api, sam, clock } = await withACodeOnScreen();

  await press("Make a new code");
  expect(screen.getByText("Make a new code? The one you have now stops working.")).toBeOnTheScreen();
  await answer("replace-join-code", "Make a new one", clock);

  expect(await screen.findByText(SECOND_CODE)).toBeOnTheScreen();
  expect(screen.queryByTestId("replace-join-code")).not.toBeOnTheScreen();
  expect(screen.queryByText(FIRST_CODE)).not.toBeOnTheScreen();
  expect((await api.redeemJoinCode(sam, FIRST_CODE)).ok).toBe(false);
});

it("says a code is out on coming back, since Lovekeep can't show it again, and offers a new one", async () => {
  await withACodeOnScreen();
  await press("Back");
  await press("Invite your partner");

  expect(await screen.findByText(new RegExp(`You have a code that works until ${WORKS_UNTIL}`))).toBeOnTheScreen();
  expect(screen.queryByText(FIRST_CODE)).not.toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Make a new code" })).toBeEnabled();
});

it("says so when Lovekeep can't be reached, and opens once it can", async () => {
  const couple = await alexWithSamNotYetJoined();
  couple.api.setUnreachable(new Set(["getHouseholdInvite"]));
  await invitingFromHome(couple);
  expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();

  couple.api.setUnreachable(false);
  await press("Try again");

  expect(await screen.findByRole("button", { name: "Get a code" })).toBeEnabled();
});

it("sees by itself that the partner has joined, and then no longer offers the invite", async () => {
  const couple = await withACodeOnScreen();
  for (let checks = 0; checks < 3; checks += 1) await secondsPass(5);
  await samJoins(couple, FIRST_CODE);
  await secondsPass(5);

  expect(await screen.findByText(SAM_HAS_JOINED)).toBeOnTheScreen();
  await press("Go to Home");

  expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Invite your partner" })).not.toBeOnTheScreen();
});

it("checks on the code every 5 seconds, no sooner", async () => {
  const couple = await withACodeOnScreen();
  await secondsPass(5);
  await samJoins(couple, FIRST_CODE);

  await secondsPass(4);
  expect(screen.queryByText(SAM_HAS_JOINED)).not.toBeOnTheScreen();
  await secondsPass(1);

  expect(await screen.findByText(SAM_HAS_JOINED)).toBeOnTheScreen();
});

it("says to wait a while after too many codes, never how long", async () => {
  const couple = await alexWithSamNotYetJoined();
  await invitingFromHome(couple, { api: { ...couple.api, createHouseholdInvite: async () => err("rate-limited") } });

  await press("Get a code");

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Lovekeep can't make another code just yet. Wait a while, then try again.",
  );
});

it("sees that the partner has joined as soon as Lovekeep comes back to the front", async () => {
  const appForeground = makeFakeAppForeground();
  const couple = await withACodeOnScreen({ appForeground });
  await samJoins(couple, FIRST_CODE);

  await act(async () => appForeground.returnToLovekeep());

  expect(screen.getByText(SAM_HAS_JOINED)).toBeOnTheScreen();
});

it("never says the code stopped working while it finds out that the partner has joined", async () => {
  const couple = await withACodeOnScreen();
  await samJoins(couple, FIRST_CODE);
  const release = couple.api.holdReplies("getHousehold");
  await secondsPass(5);
  expect(screen.queryByText(CODE_ENDED)).not.toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Get a code" })).not.toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Share the code" })).toBeDisabled();
  release();

  expect(await screen.findByText(SAM_HAS_JOINED)).toBeOnTheScreen();
});

it("keeps the code on screen, and tries again, while Lovekeep can't say whether the partner has joined", async () => {
  const couple = await withACodeOnScreen();
  await samJoins(couple, FIRST_CODE);
  couple.api.setUnreachable(new Set(["getHousehold"]));
  await secondsPass(5);

  expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
  expect(screen.getByText(FIRST_CODE)).toBeOnTheScreen();
  expect(screen.queryByText(CODE_ENDED)).not.toBeOnTheScreen();
  couple.api.setUnreachable(false);
  await secondsPass(5);

  expect(await screen.findByText(SAM_HAS_JOINED)).toBeOnTheScreen();
});

it("says a code has ended when it did, and nobody joined", async () => {
  const { api, alex } = await withACodeOnScreen();
  await api.cancelHouseholdInvite(alex);
  await secondsPass(5);

  expect(await screen.findByText(CODE_ENDED)).toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Get a code" })).toBeEnabled();
});

it("keeps a code made after the last one ended, when two checks had answered together", async () => {
  const couple = await alexWithSamNotYetJoined();
  const { api, alex } = couple;
  const appForeground = makeFakeAppForeground();
  const loadsHeld: (() => void)[] = [];
  let holding = false;
  const getHousehold: typeof api.getHousehold = async (token) => {
    if (holding) await new Promise<void>((release) => loadsHeld.push(release));
    return api.getHousehold(token);
  };
  const nextLoadArrives = () => act(async () => loadsHeld.shift()?.());
  await invitingFromHome(couple, { appForeground, api: { ...api, getHousehold } });
  await press("Get a code");
  await screen.findByText(FIRST_CODE);

  await api.cancelHouseholdInvite(alex);
  const checksAnswer = api.holdReplies("getHouseholdInvite");
  await secondsPass(5);
  await act(async () => appForeground.returnToLovekeep());
  holding = true;
  await act(async () => checksAnswer());
  await nextLoadArrives();
  await press("Get a code");
  await screen.findByText(SECOND_CODE);
  await nextLoadArrives();

  expect(screen.getByText(SECOND_CODE)).toBeOnTheScreen();
  holding = false;
  await samJoins(couple, SECOND_CODE);
  await secondsPass(5);
  expect(await screen.findByText(SAM_HAS_JOINED)).toBeOnTheScreen();
});

it("isn't offered to someone whose partner is already in", async () => {
  const couple = await alexWithSamNotYetJoined();
  const made = await couple.api.createHouseholdInvite(couple.alex);
  if (!made.ok) throw new Error(made.error);
  await samJoins(couple, made.value.joinCode);
  await renderAppWith(couple.phoneOf(couple.sam));

  expect(await screen.findByText("Welcome, Sam & Alex")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Invite your partner" })).not.toBeOnTheScreen();
});

it("stops checking once the inviter has left the screen", async () => {
  const appForeground = makeFakeAppForeground();
  const { api } = await withACodeOnScreen({ appForeground });
  await press("Back");
  await screen.findByRole("button", { name: "Invite your partner" });
  // A check nobody is there to see changes nothing on screen or in Lovekeep, so only the calls show it.
  const checks = jest.spyOn(api, "getHouseholdInvite");

  await secondsPass(15);
  expect(checks).not.toHaveBeenCalled();
  await act(async () => appForeground.returnToLovekeep());

  const homesOwnCheck = 1;
  expect(checks).toHaveBeenCalledTimes(homesOwnCheck);
});

it("disables its buttons and doesn't check while a cancel is on its way", async () => {
  const { api, clock } = await withACodeOnScreen();
  // A check that overlaps the cancel changes nothing on screen or in Lovekeep, so only the calls show it.
  const checks = jest.spyOn(api, "getHouseholdInvite");
  api.holdReplies("cancelHouseholdInvite");
  await press("Cancel the code");
  await answer("cancel-join-code", "Cancel it", clock);

  await secondsPass(15);

  for (const name of ["Share the code", "Keep this code", "Cancel it"]) {
    expect(screen.getByRole("button", { name })).toBeDisabled();
  }
  expect(checks).not.toHaveBeenCalled();
});

it("opens onboarding instead for someone signed out", async () => {
  const { alex, phoneOf } = await alexWithSamNotYetJoined();
  const signedOut = phoneOf(alex, { sessionStore: makeFakeSessionStore() });
  const app = await renderAppWith(signedOut, { openedAt: "/invite-partner" });

  expect(await screen.findByRole("button", { name: "Get started" })).toBeOnTheScreen();
  expect(app.getPathname()).toBe("/onboarding");
});

describe("when someone has used the code", () => {
  const QUESTION = "Someone just used your code. Was that your partner?";

  const askedAboutSam = async () => {
    const couple = await withACodeOnScreen();
    await couple.api.redeemJoinCode(couple.sam, FIRST_CODE);
    couple.clock.advance(5 * 60_000);
    await secondsPass(5);
    await screen.findByText(QUESTION);
    couple.clock.advance(1000);
    return couple;
  };

  const progressOfSam = async ({ api, sam }: Awaited<ReturnType<typeof askedAboutSam>>) => {
    const progress = await api.getJoinProgress(sam);
    return progress.ok && progress.value.status;
  };

  it("asks whether it was the partner, with when, what to check, and the safe answer first", async () => {
    await askedAboutSam();

    expect(screen.getByText("They used it on Saturday, November 21 at 10:00 AM.")).toBeOnTheScreen();
    expect(screen.getByText(/It should say “Waiting for your partner”/)).toBeOnTheScreen();
    expect(screen.getAllByRole("button").map((button) => button.props.accessibilityLabel)).toEqual([
      "Back",
      "Yes, let them in",
      "No, it wasn't",
    ]);
  });

  it("ignores a yes straight after going back from turning them away", async () => {
    const couple = await askedAboutSam();
    await press("No, it wasn't");
    await press("Go back");

    await press("Yes, let them in");
    expect(await progressOfSam(couple)).toBe("waiting");
    couple.clock.advance(1000);
    await press("Yes, let them in");

    expect(await screen.findByText(SAM_HAS_JOINED)).toBeOnTheScreen();
  });

  it("keeps the question, and says so, when a yes can't reach Lovekeep", async () => {
    const { api } = await askedAboutSam();
    api.setUnreachable(new Set(["confirmWaitingJoin"]));

    await press("Yes, let them in");
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't reach Lovekeep. Please try again.");
    expect(screen.getByText(QUESTION)).toBeOnTheScreen();
    await secondsPass(5);

    expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
    expect(screen.getByText(QUESTION)).toBeOnTheScreen();
  });

  const robinTakesSamsPlace = async ({ api, sam }: Couple) => {
    const robin = await signedIn(api, "Robin");
    await api.withdrawWaitingJoin(sam);
    await api.redeemJoinCode(robin, FIRST_CODE);
    return robin;
  };

  const warningAndYesInReadingOrder = () =>
    screen.getAllByText(/^(The last person stopped waiting|Yes, let them in)/).map(({ props }) => props.children);

  it.each(["yes", "no"])("answers for nobody else when another person took their place just before a %s", async (said) => {
    const couple = await askedAboutSam();
    const { api, alex, clock } = couple;
    if (said === "no") await press("No, it wasn't");
    const robin = await robinTakesSamsPlace(couple);

    if (said === "yes") await press("Yes, let them in");
    else await answer("decline-join", "Turn them away", clock);

    expect(await screen.findByRole("alert")).toHaveTextContent(/^The last person stopped waiting/);
    expect(await api.getJoinProgress(robin)).toMatchObject({ value: { status: "waiting" } });
    expect((await api.getHouseholdInvite(alex)).ok).toBe(true);
  });

  it("says the code has been used again even when a check found nobody waiting in between, and beside why a yes failed", async () => {
    const { api, sam, clock } = await askedAboutSam();
    await api.withdrawWaitingJoin(sam);
    await secondsPass(5);
    await screen.findByText(/^They're not waiting any more/);
    await api.redeemJoinCode(await signedIn(api, "Robin"), FIRST_CODE);
    await secondsPass(5);

    expect(await screen.findByText(QUESTION)).toBeOnTheScreen();
    expect(screen.getByRole("alert")).toHaveTextContent(/^The last person stopped waiting/);
    expect(screen.queryByText(/^They're not waiting any more/)).not.toBeOnTheScreen();
    expect(warningAndYesInReadingOrder()).toEqual([expect.stringMatching(/^The last person/), "Yes, let them in"]);
    api.setUnreachable(new Set(["confirmWaitingJoin"]));
    clock.advance(1000);
    await press("Yes, let them in");

    expect(await screen.findByText("We couldn't reach Lovekeep. Please try again.")).toBeOnTheScreen();
    expect(screen.getByText(/^The last person stopped waiting/)).toBeOnTheScreen();
  });

  it("closes the question about turning them away when a check finds another person in their place", async () => {
    const couple = await askedAboutSam();
    await press("No, it wasn't");
    const robin = await robinTakesSamsPlace(couple);

    await secondsPass(5);

    expect(await screen.findByRole("alert")).toHaveTextContent(/^The last person stopped waiting/);
    expect(screen.queryByTestId("decline-join")).not.toBeOnTheScreen();
    expect(await couple.api.getJoinProgress(robin)).toMatchObject({ value: { status: "waiting" } });
  });

  it("lets the partner in on yes", async () => {
    const couple = await askedAboutSam();

    await press("Yes, let them in");

    expect(await screen.findByText(SAM_HAS_JOINED)).toBeOnTheScreen();
    expect(await progressOfSam(couple)).toBe("has-household");
  });

  it("ignores a yes in the first second, when the question has just appeared under a finger", async () => {
    const couple = await withACodeOnScreen();
    await couple.api.redeemJoinCode(couple.sam, FIRST_CODE);
    await secondsPass(5);

    await press("Yes, let them in");

    expect(await progressOfSam(couple)).toBe("waiting");
  });

  it("turns them away only after asking, and says the code has ended", async () => {
    const couple = await askedAboutSam();

    await press("No, it wasn't");
    expect(within(screen.getByTestId("decline-join")).getAllByRole("button")[0]).toHaveAccessibleName("Go back");
    await answer("decline-join", "Go back", couple.clock);
    expect(await progressOfSam(couple)).toBe("waiting");

    await press("No, it wasn't");
    await answer("decline-join", "Turn them away", couple.clock);

    expect(await screen.findByText(/^They weren't let in, and that code has stopped working/)).toBeOnTheScreen();
    expect(await progressOfSam(couple)).toBe("not-waiting");
    expect((await couple.api.redeemJoinCode(couple.sam, FIRST_CODE)).ok).toBe(false);
  });

  it.each(["yes", "no"])("offers to cancel a code that still works when they stopped waiting just before a %s", async (said) => {
    const { api, alex, sam, clock } = await askedAboutSam();
    await api.withdrawWaitingJoin(sam);

    if (said === "yes") await press("Yes, let them in");
    else {
      await press("No, it wasn't");
      await answer("decline-join", "Turn them away", clock);
    }
    expect(await screen.findByText(/^They're not waiting any more, but your code still works/)).toBeOnTheScreen();
    await press("Cancel the code");
    await answer("cancel-join-code", "Cancel it", clock);

    expect(await screen.findByText("Your code is cancelled. Nobody can join with it.")).toBeOnTheScreen();
    expect((await api.getHouseholdInvite(alex)).ok).toBe(false);
  });

  it("shows the partner is in when a yes went through but its answer was lost", async () => {
    const couple = await askedAboutSam();
    await alexSaysItWasSam(couple);

    await press("Yes, let them in");

    expect(await screen.findByText(/^Sam has joined/)).toBeOnTheScreen();
  });

  it("says so on Home on coming back to Lovekeep, and leads to the question", async () => {
    const couple = await alexWithSamNotYetJoined();
    const joinCode = await alexMakesACode(couple);
    const appForeground = makeFakeAppForeground();
    await renderAppWith(couple.phoneOf(couple.alex, { appForeground }));
    await screen.findByRole("button", { name: "Invite your partner" });

    await couple.api.redeemJoinCode(couple.sam, joinCode);
    await act(async () => appForeground.returnToLovekeep());
    expect(await screen.findByText("Someone used your code and is waiting to join.")).toBeOnTheScreen();
    await press("See if it was your partner");

    expect(await screen.findByText(QUESTION)).toBeOnTheScreen();
  });
});
