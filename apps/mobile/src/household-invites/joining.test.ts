import { err, HouseholdId, MemberId, ok, type HouseholdView } from "@lovekeep/shared";
import {
  afterCodeSent,
  afterCodeTyped,
  afterHouseholdFound,
  afterProgressChecked,
  afterReloadForHome,
  afterWithdrawn,
  beforeYourData,
  joinNoticeIsAProblem,
  progressCheckWaitMs,
  type JoinShown,
} from "./joining";

const householdWithPartner = (partner: "joined" | "not joined"): HouseholdView => ({
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Sam", loveLanguages: [], linked: true, you: true },
    {
      id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"),
      name: "Alex",
      loveLanguages: [],
      linked: partner === "joined",
      you: false,
    },
  ],
});

const CHECKING: JoinShown = { kind: "checking" };
const UNREACHABLE: JoinShown = { kind: "unreachable" };
const WAITING: JoinShown = { kind: "waiting" };
const WAITING_ON_ANOTHER: JoinShown = { kind: "waiting", onAnotherCode: true };
const IN = ok({ status: "has-household", household: householdWithPartner("joined") } as const);
const STILL = ok({ status: "waiting" } as const);
const NOT_WAITING = ok({ status: "not-waiting" } as const);

const enterCodeSaying = (notice: string) => ({ kind: "show", shown: { kind: "enter-code", notice } });
const waitingSaying = (notice: string) => ({ kind: "show", shown: { kind: "waiting", notice } });

describe("afterCodeTyped", () => {
  it("reads a code typed loosely", () => {
    expect(afterCodeTyped(" 7kq2m x9d4t ")).toEqual({ kind: "send", joinCode: "7KQ2MX9D4T" });
  });

  it.each([
    ["nothing", ""],
    ["a code cut short", "7KQ2M"],
    ["the whole message it came in", "Join me on Lovekeep. Get the app, sign in, tap “I have a code” and enter 7KQ2M-X9D4T."],
  ])("says %s isn't a code", (_, typed) => {
    expect(afterCodeTyped(typed)).toEqual(enterCodeSaying("join.notACode"));
  });
});

describe("afterCodeSent", () => {
  it("waits for the partner", () => {
    expect(afterCodeSent(ok({ status: "waiting" }))).toEqual({ kind: "show", shown: WAITING });
  });

  it.each([
    ["join-code-not-valid", enterCodeSaying("join.codeNotValid")],
    ["rate-limited", enterCodeSaying("join.notJustYet")],
    ["unreachable", enterCodeSaying("common.unreachable")],
    ["already-waiting-to-join", { kind: "show", shown: WAITING_ON_ANOTHER }],
    ["already-in-this-household", { kind: "show", shown: { kind: "already-in" } }],
    ["household-already-set-up", { kind: "load-household" }],
    ["signed-out", { kind: "session-decides" }],
  ] as const)("after %s", (error, next) => {
    expect(afterCodeSent(err(error))).toEqual(next);
  });
});

describe("afterHouseholdFound", () => {
  it("goes home when the partner is in it, as after a join whose answer was lost", () => {
    expect(afterHouseholdFound(ok(householdWithPartner("joined")))).toEqual({ kind: "go-home" });
  });

  it("says to delete it first when it's the person's own", () => {
    expect(afterHouseholdFound(ok(householdWithPartner("not joined")))).toEqual({
      kind: "show",
      shown: { kind: "own-household" },
    });
  });

  it("says Lovekeep can't be reached when the Household can't be loaded", () => {
    expect(afterHouseholdFound(err("unreachable"))).toEqual(enterCodeSaying("common.unreachable"));
  });

  it.each(["signed-out", "household-not-set-up"] as const)("leaves %s to the session", (error) => {
    expect(afterHouseholdFound(err(error))).toEqual({ kind: "session-decides" });
  });
});

it("opens Your data only for a Household that's still the person's own", () => {
  expect(beforeYourData(ok(householdWithPartner("not joined")), { isFocused: true })).toEqual({ kind: "open-your-data" });
  expect(beforeYourData(ok(householdWithPartner("joined")), { isFocused: true })).toEqual({ kind: "go-home" });
  expect(beforeYourData(err("unreachable"), { isFocused: true })).toEqual(enterCodeSaying("common.unreachable"));
});

it("opens nothing once the person has left the screen", () => {
  const households = [householdWithPartner("not joined"), householdWithPartner("joined")];
  const steps = households.map((household) => beforeYourData(ok(household), { isFocused: false }));
  expect(steps).toEqual([{ kind: "stay" }, { kind: "stay" }]);
});

describe("afterReloadForHome", () => {
  const outOfReach = err("unreachable");
  const atSetup = (shown: JoinShown) => ({ shown, atSetup: true, isFocused: true });
  const atJoinCode = (isFocused: boolean) => ({ shown: { kind: "already-in" }, atSetup: false, isFocused }) as const;

  it("leaves a Household that loaded at setup to the session, which opens Home", () => {
    expect(afterReloadForHome(ok(undefined), atSetup(WAITING))).toEqual({ kind: "session-decides" });
  });

  it("says Lovekeep can't be reached where the person is at setup, and never shows the setup form", () => {
    expect(afterReloadForHome(outOfReach, atSetup(WAITING))).toEqual(waitingSaying("join.cantCheck"));
    expect(afterReloadForHome(outOfReach, atSetup({ kind: "enter-code" }))).toEqual(enterCodeSaying("common.unreachable"));
    expect(afterReloadForHome(outOfReach, atSetup(CHECKING))).toEqual({ kind: "show", shown: UNREACHABLE });
  });

  it.each([
    ["loaded", ok(undefined)],
    ["couldn't be loaded", outOfReach],
  ])("opens Home from the code screen when the Household %s, only while the person is still there", (_, reloaded) => {
    expect(afterReloadForHome(reloaded, atJoinCode(true))).toEqual({ kind: "open-home" });
    expect(afterReloadForHome(reloaded, atJoinCode(false))).toEqual({ kind: "stay" });
  });
});

describe("afterProgressChecked", () => {
  it.each([CHECKING, WAITING])("goes home from $kind once there's a Household", (shown) => {
    expect(afterProgressChecked(shown, IN)).toEqual({ kind: "go-home" });
  });

  it.each([CHECKING, UNREACHABLE])("goes from $kind to the wait someone left, and to setup only without one", (shown) => {
    expect(afterProgressChecked(shown, STILL)).toEqual({ kind: "show", shown: WAITING });
    expect(afterProgressChecked(shown, NOT_WAITING)).toEqual({ kind: "show", shown: { kind: "set-up" } });
    expect(afterProgressChecked(shown, err("unreachable"))).toEqual({ kind: "show", shown: UNREACHABLE });
  });

  it("says a wait has ended, never why", () => {
    expect(afterProgressChecked(WAITING, NOT_WAITING)).toEqual(enterCodeSaying("join.waitEnded"));
  });

  it("keeps waiting while Lovekeep can't be reached", () => {
    expect(afterProgressChecked(WAITING, err("unreachable"))).toEqual(waitingSaying("join.cantCheck"));
  });

  it.each([
    ["join.cantCheck", WAITING],
    ["common.unreachable", WAITING],
    ["join.notJustYet", { kind: "waiting", notice: "join.notJustYet" }],
    ["join.stillWaiting", { kind: "waiting", notice: "join.stillWaiting" }],
  ] as const)("once Lovekeep answers, turns %s into what's still true", (notice, shown) => {
    expect(afterProgressChecked({ kind: "waiting", notice }, STILL)).toEqual({ kind: "show", shown });
  });

  it("leaves a sign-out while waiting to the session", () => {
    expect(afterProgressChecked(WAITING, err("signed-out"))).toEqual({ kind: "session-decides" });
  });
});

describe("afterWithdrawn", () => {
  it.each([
    ["the withdrawal went through", ok(undefined), NOT_WAITING, enterCodeSaying("join.withdrew")],
    ["the wait had already ended", err("no-waiting-join"), NOT_WAITING, enterCodeSaying("join.waitEnded")],
    ["the partner said yes just before", err("no-waiting-join"), IN, { kind: "go-home" }],
    ["their own code landed after it", err("no-waiting-join"), STILL, waitingSaying("join.stillWaiting")],
    ["there were too many tries", err("rate-limited"), STILL, waitingSaying("join.notJustYet")],
    ["it couldn't reach Lovekeep", err("unreachable"), STILL, waitingSaying("common.unreachable")],
    ["the check after it finds them still waiting", ok(undefined), STILL, waitingSaying("join.stillWaiting")],
    ["the partner said yes and it went through too", ok(undefined), IN, { kind: "go-home" }],
    ["they turn out to be signed out", ok(undefined), err("signed-out"), { kind: "session-decides" }],
    ["Lovekeep can't say how the join stands", ok(undefined), err("unreachable"), waitingSaying("common.unreachable")],
  ] as const)("when %s", (_, withdrawn, progress, next) => {
    expect(afterWithdrawn(WAITING, withdrawn, progress)).toEqual(next);
  });
});

it("remembers that the wait is on another code after a failed check, a failed reload, a good check and a failed withdrawal", () => {
  const onAnother = (notice: string) => ({ kind: "show", shown: { ...WAITING_ON_ANOTHER, notice } });
  expect(afterProgressChecked(WAITING_ON_ANOTHER, err("unreachable"))).toEqual(onAnother("join.cantCheck"));
  expect(
    afterReloadForHome(err("unreachable"), { shown: WAITING_ON_ANOTHER, atSetup: true, isFocused: true }),
  ).toEqual(onAnother("join.cantCheck"));
  expect(afterProgressChecked(WAITING_ON_ANOTHER, STILL)).toEqual({ kind: "show", shown: WAITING_ON_ANOTHER });
  expect(afterWithdrawn(WAITING_ON_ANOTHER, err("rate-limited"), STILL)).toEqual(onAnother("join.notJustYet"));
  expect(afterWithdrawn(WAITING_ON_ANOTHER, ok(undefined), err("unreachable"))).toEqual(onAnother("common.unreachable"));
});

it("treats a wait that's over as news, and everything else as a problem", () => {
  const notices = ["join.withdrew", "join.waitEnded", "join.notACode", "join.stillWaiting"] as const;
  expect(notices.map(joinNoticeIsAProblem)).toEqual([false, false, true, true]);
});

it("checks at once on opening, every 5 seconds while waiting or out of reach, and otherwise not at all", () => {
  expect([CHECKING, WAITING, UNREACHABLE, { kind: "enter-code" } as const].map(progressCheckWaitMs)).toEqual([0, 5000, 5000, undefined]);
});
