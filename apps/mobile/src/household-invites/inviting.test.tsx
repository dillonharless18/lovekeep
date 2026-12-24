import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { initI18n } from "../i18n";
import { alexWithSamNotYetJoined } from "../test-support/couple";
import { renderAppWith } from "../test-support/render-app";
import { makeFakeJoinCodeSharer } from "./fake-join-code-sharer";

beforeAll(async () => {
  await initI18n("en");
});

const FIRST_CODE = "11111-11111";
const SECOND_CODE = "22222-22222";
const WORKS_UNTIL = "Saturday, November 28 at 10:00 AM";

const press = async (name: string) => fireEvent.press(await screen.findByRole("button", { name }));
const seconds = (count: number) =>
  act(async () => {
    jest.advanceTimersByTime(count * 1000);
  });

const invitingFromHome = async (couple: Awaited<ReturnType<typeof alexWithSamNotYetJoined>>) => {
  const joinCodeSharer = makeFakeJoinCodeSharer();
  const app = await renderAppWith(couple.phoneOf(couple.alex, { joinCodeSharer }));
  await press("Invite your partner");
  return { app, joinCodeSharer };
};

const withACodeOnScreen = async () => {
  const couple = await alexWithSamNotYetJoined();
  const phone = await invitingFromHome(couple);
  await press("Get a code");
  await screen.findByText(FIRST_CODE);
  return { ...couple, ...phone };
};

const samJoins = async ({ api, alex, sam }: Awaited<ReturnType<typeof alexWithSamNotYetJoined>>, code: string) => {
  await api.redeemJoinCode(sam, code);
  const invite = await api.getHouseholdInvite(alex);
  if (!invite.ok || !invite.value.waitingJoin) throw new Error("Sam isn't waiting");
  await api.confirmWaitingJoin(alex, invite.value.waitingJoin.id);
};

const answer = async (question: string, name: string, clock: { readonly advance: (ms: number) => void }) => {
  clock.advance(1000);
  await fireEvent.press(within(screen.getByTestId(question)).getByRole("button", { name }));
};

it("shows a new code and until when it works, and shares it from the phone's share sheet", async () => {
  const { joinCodeSharer } = await withACodeOnScreen();

  expect(screen.getByText(`It works once, until ${WORKS_UNTIL}.`)).toBeOnTheScreen();
  await press("Share the code");

  expect(joinCodeSharer.shared()).toEqual([
    `Join me on Kin. Get the app, sign in, tap “I have a code” and enter ${FIRST_CODE}. It works until ${WORKS_UNTIL}.`,
  ]);
});

it("says so when the phone can't share, with the code still there to read out", async () => {
  const { phoneOf, alex } = await alexWithSamNotYetJoined();
  await renderAppWith(phoneOf(alex, { joinCodeSharer: makeFakeJoinCodeSharer({ available: false }) }));
  await press("Invite your partner");
  await press("Get a code");
  await press("Share the code");

  expect(await screen.findByText(/couldn't share the code/)).toBeOnTheScreen();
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
  expect(screen.queryByText(FIRST_CODE)).not.toBeOnTheScreen();
  expect((await api.redeemJoinCode(sam, FIRST_CODE)).ok).toBe(false);
});

it("says a code is out on coming back, since Kin can't show it again, and offers a new one", async () => {
  await withACodeOnScreen();
  await press("Back");
  await press("Invite your partner");

  expect(await screen.findByText(new RegExp(`You have a code that works until ${WORKS_UNTIL}`))).toBeOnTheScreen();
  expect(screen.queryByText(FIRST_CODE)).not.toBeOnTheScreen();
  expect(screen.getByRole("button", { name: "Make a new code" })).toBeEnabled();
});

it("says so when Kin can't be reached, and opens once it can", async () => {
  const couple = await alexWithSamNotYetJoined();
  couple.api.setUnreachable(new Set(["getHouseholdInvite"]));
  await invitingFromHome(couple);
  expect(await screen.findByText("We couldn't reach Kin. Please try again.")).toBeOnTheScreen();

  couple.api.setUnreachable(false);
  await press("Try again");

  expect(await screen.findByRole("button", { name: "Get a code" })).toBeEnabled();
});

it("sees by itself that the partner has joined, and then no longer offers the invite", async () => {
  const couple = await withACodeOnScreen();
  await samJoins(couple, FIRST_CODE);
  await seconds(5);

  expect(await screen.findByText("Sam has joined. You both see the same things in Kin now.")).toBeOnTheScreen();
  await press("Go to Home");

  expect(await screen.findByText("Welcome, Alex & Sam")).toBeOnTheScreen();
  expect(screen.queryByRole("button", { name: "Invite your partner" })).not.toBeOnTheScreen();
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
