import { DeviceToken, err, ok } from "@lovekeep/shared";
import {
  afterUnregistering,
  beforeUnregistering,
  signOutStanding,
  stillSignedInAfter,
  stillSignedInMessage,
  type SignOutFacts,
} from "./sign-out";

const facts: SignOutFacts = {
  sessionHeld: true,
  standing: "newest",
  recordingStartedSince: false,
  remindersOff: false,
};
const unregisteredFacts: SignOutFacts = { ...facts, remindersOff: true };
const unregister = { kind: "unregister", token: DeviceToken.parse("ExponentPushToken[kept]") } as const;
const overtaken = { kind: "overtaken" };

describe("signOutStanding", () => {
  it("replaces an older press while a newer one waits, and calls it late once the newer one is answered", () => {
    expect(signOutStanding(2, { newest: 2, answered: 0 })).toBe("newest");
    expect(signOutStanding(1, { newest: 2, answered: 0 })).toBe("replaced");
    expect(signOutStanding(1, { newest: 2, answered: 2 })).toBe("late");
  });
});

describe("beforeUnregistering", () => {
  it("unregisters the phone first, or signs out at once when Lovekeep knows no phone", () => {
    expect(beforeUnregistering(facts, unregister)).toEqual(unregister);
    expect(beforeUnregistering(facts, { kind: "sign-out" })).toEqual({ kind: "sign-out", by: "person" });
  });

  it.each([
    ["the session is no longer held", { sessionHeld: false }],
    ["a newer press waits", { standing: "replaced" }],
    ["a newer press was answered", { standing: "late" }],
  ] as const)("does nothing once %s", (_, change) => {
    expect(beforeUnregistering({ ...facts, recordingStartedSince: true, ...change }, unregister)).toEqual(overtaken);
  });

  it("drops the sign-out for a recording started since, and registers again only a phone that was unregistered", () => {
    const since = { recordingStartedSince: true };
    expect(beforeUnregistering({ ...facts, ...since }, unregister)).toEqual({ kind: "drop", registerAgain: false });
    expect(beforeUnregistering({ ...unregisteredFacts, ...since }, unregister)).toEqual({ kind: "drop", registerAgain: true });
  });
});

describe("afterUnregistering", () => {
  it("signs out for the person once Lovekeep has unregistered the phone", () => {
    expect(afterUnregistering(unregisteredFacts, ok(undefined))).toEqual({ kind: "sign-out", by: "person" });
  });

  it("drops the sign-out for a recording started since, and registers the phone again", () => {
    expect(afterUnregistering({ ...unregisteredFacts, recordingStartedSince: true }, ok(undefined))).toEqual({
      kind: "drop",
      registerAgain: true,
    });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("never drops it once Lovekeep answers %s", (error) => {
    expect(afterUnregistering(facts, err(error))).toEqual({ kind: "sign-out", by: "person" });
    expect(afterUnregistering({ ...facts, recordingStartedSince: true }, err(error))).toEqual({ kind: "sign-out", by: "lovekeep" });
    expect(afterUnregistering({ ...facts, standing: "late" }, err(error))).toMatchObject({ kind: "sign-out" });
  });

  it.each(["unreachable", "rate-limited"] as const)("stays signed in when Lovekeep is %s, registering again a phone an older press unregistered", (problem) => {
    expect(afterUnregistering(facts, err(problem))).toEqual({ kind: "stay", problem, registerAgain: false });
    expect(afterUnregistering(unregisteredFacts, err(problem))).toEqual({ kind: "stay", problem, registerAgain: true });
  });

  it.each([ok(undefined), err("unreachable"), err("signed-out")] as const)(
    "does nothing once a newer press waits, or the session is no longer held: %j",
    (answer) => {
      const since = { ...unregisteredFacts, recordingStartedSince: true };
      expect(afterUnregistering({ ...since, standing: "replaced" }, answer)).toEqual(overtaken);
      expect(afterUnregistering({ ...since, sessionHeld: false }, answer)).toEqual(overtaken);
    },
  );

  it("only registers the phone again when an older press is answered after the newer one left the person signed in", () => {
    expect(afterUnregistering({ ...unregisteredFacts, standing: "late" }, ok(undefined))).toEqual({ kind: "register-again" });
    expect(afterUnregistering({ ...facts, standing: "late" }, err("unreachable"))).toEqual(overtaken);
  });
});

describe("stillSignedInAfter", () => {
  const failed = { kind: "stay", problem: "unreachable", registerAgain: false } as const;

  it("gives the reason wherever the person is when it was dropped, and once they've left Your data when it failed", () => {
    expect(stillSignedInAfter({ kind: "drop", registerAgain: false }, "on-your-data")).toBe("recording-started");
    expect(stillSignedInAfter(failed, "left")).toBe("not-carried-out");
    expect(stillSignedInAfter(failed, "on-your-data")).toBeUndefined();
  });

  it.each([{ kind: "sign-out", by: "person" }, { kind: "overtaken" }, { kind: "register-again" }, unregister] as const)(
    "says nothing after %j",
    (step) => {
      expect(stillSignedInAfter(step, "left")).toBeUndefined();
    },
  );

  it("words each reason", () => {
    expect(stillSignedInMessage("recording-started")).toBe("yourData.stillSignedInToRecord");
    expect(stillSignedInMessage("not-carried-out")).toBe("yourData.stillSignedInAfterFailure");
  });
});
