import { DeviceToken, err, ok } from "@lovekeep/shared";
import {
  afterUnregistering,
  beforeUnregistering,
  signOutStanding,
  signOutWaits,
  stillSignedInAfter,
  stillSignedInMessage,
  type SignOutFacts,
} from "./sign-out";

const facts: SignOutFacts = { sessionHeld: true, standing: "newest", recordingStartedSince: false };
const unregister = { kind: "unregister", token: DeviceToken.parse("ExponentPushToken[kept]") } as const;
const overtaken = { kind: "overtaken" };

describe("signOutStanding", () => {
  it("calls a press late once every press is settled, and replaced once a newer one waits after that", () => {
    expect(signOutStanding(2, { newest: 2, settled: 0 })).toBe("newest");
    expect(signOutStanding(1, { newest: 2, settled: 0 })).toBe("older");
    expect(signOutStanding(2, { newest: 2, settled: 2 })).toBe("late");
    expect(signOutStanding(2, { newest: 3, settled: 2 })).toBe("replaced");
    expect(signOutWaits({ newest: 3, settled: 2 })).toBe(true);
    expect(signOutWaits({ newest: 2, settled: 2 })).toBe(false);
  });
});

describe("beforeUnregistering", () => {
  it("unregisters the phone first, or signs out at once when Lovekeep knows no phone", () => {
    expect(beforeUnregistering(facts, ok(unregister))).toEqual(unregister);
    expect(beforeUnregistering(facts, ok({ kind: "sign-out" }))).toEqual({ kind: "sign-out", by: "person" });
  });

  it.each([
    ["the session is no longer held", { sessionHeld: false }],
    ["a newer press waits", { standing: "older" }],
    ["a newer press waits after it was settled", { standing: "replaced" }],
    ["a newer press was answered", { standing: "late" }],
  ] as const)("does nothing once %s", (_, change) => {
    expect(beforeUnregistering({ ...facts, recordingStartedSince: true, ...change }, ok(unregister))).toEqual(overtaken);
  });

  it("stays signed in when the phone wasn't ready in time, and drops the sign-out for a recording started since, ready or not", () => {
    expect(beforeUnregistering(facts, err("unreachable"))).toEqual({ kind: "stay", problem: "unreachable" });
    const since = { ...facts, recordingStartedSince: true };
    expect(beforeUnregistering(since, ok(unregister))).toEqual({ kind: "drop" });
    expect(beforeUnregistering(since, err("unreachable"))).toEqual({ kind: "drop" });
  });
});

describe("afterUnregistering", () => {
  it.each(["newest", "older"] as const)("signs out once Lovekeep accepts the %s press, or drops it for a recording started since", (standing) => {
    expect(afterUnregistering({ ...facts, standing }, ok(undefined))).toEqual({ kind: "sign-out", by: "person" });
    expect(afterUnregistering({ ...facts, standing, recordingStartedSince: true }, ok(undefined))).toEqual({ kind: "drop" });
  });

  it.each(["signed-out", "household-not-set-up"] as const)("never drops it once Lovekeep answers %s", (error) => {
    expect(afterUnregistering(facts, err(error))).toEqual({ kind: "sign-out", by: "person" });
    expect(afterUnregistering({ ...facts, recordingStartedSince: true }, err(error))).toEqual({ kind: "sign-out", by: "lovekeep" });
    expect(afterUnregistering({ ...facts, standing: "late" }, err(error))).toMatchObject({ kind: "sign-out" });
  });

  it.each(["unreachable", "rate-limited"] as const)("stays signed in when Lovekeep is %s for the newest press, and ignores that for an older one", (problem) => {
    expect(afterUnregistering(facts, err(problem))).toEqual({ kind: "stay", problem });
    expect(afterUnregistering({ ...facts, standing: "older" }, err(problem))).toEqual(overtaken);
  });

  it.each([ok(undefined), err("unreachable"), err("signed-out")] as const)(
    "does nothing once a newer press waits after it was settled, or the session is no longer held: %j",
    (answer) => {
      const since = { ...facts, recordingStartedSince: true };
      expect(afterUnregistering({ ...since, standing: "replaced" }, answer)).toEqual(overtaken);
      expect(afterUnregistering({ ...since, sessionHeld: false }, answer)).toEqual(overtaken);
    },
  );

  it.each([ok(undefined), err("unreachable")] as const)("only registers the phone again when the answer comes late: %j", (answer) => {
    expect(afterUnregistering({ ...facts, standing: "late" }, answer)).toEqual({ kind: "register-again" });
  });
});

describe("stillSignedInAfter", () => {
  const failed = { kind: "stay", problem: "unreachable" } as const;

  it("gives the reason wherever the person is when it was dropped, and once they've left Your data when it failed", () => {
    expect(stillSignedInAfter({ kind: "drop" }, "on-your-data")).toBe("recording-started");
    expect(stillSignedInAfter(failed, "left")).toBe("not-carried-out");
    expect(stillSignedInAfter(failed, "on-your-data")).toBeUndefined();
  });

  it.each([{ kind: "sign-out", by: "person" }, { kind: "overtaken" }, { kind: "register-again" }, unregister] as const)(
    "says nothing after %j",
    (step) => expect(stillSignedInAfter(step, "left")).toBeUndefined(),
  );

  it("words each reason", () => {
    expect(stillSignedInMessage("recording-started")).toBe("yourData.stillSignedInToRecord");
    expect(stillSignedInMessage("not-carried-out")).toBe("yourData.stillSignedInAfterFailure");
  });
});
