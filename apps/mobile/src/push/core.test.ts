import { DeviceToken, err, HouseholdId, MemberId, ok, type HouseholdView } from "@kin/shared";
import { sessionToRegisterDeviceFor, signOutPlan } from "./core";

const household: HouseholdView = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en", timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", linked: true, you: true },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", linked: false, you: false },
  ],
};

describe("sessionToRegisterDeviceFor", () => {
  const ready = { status: "ready", sessionToken: "session-2", household } as const;

  it("registers the device once the Household is ready, again for each new session, and once per session", () => {
    expect(sessionToRegisterDeviceFor(ready, undefined)).toBe("session-2");
    expect(sessionToRegisterDeviceFor(ready, "session-1")).toBe("session-2");
    expect(sessionToRegisterDeviceFor(ready, "session-2")).toBeUndefined();
  });

  it.each([
    { status: "loading" },
    { status: "unreachable" },
    { status: "signed-out" },
    { status: "needs-setup", sessionToken: "session-1" },
  ] as const)("waits while the session is $status", (state) => {
    expect(sessionToRegisterDeviceFor(state, undefined)).toBeUndefined();
  });
});

describe("signOutPlan", () => {
  const kept = DeviceToken.parse("ExponentPushToken[kept]");
  const current = DeviceToken.parse("ExponentPushToken[current]");

  it("unregisters the token the phone holds now, whatever was kept", () => {
    expect(signOutPlan(kept, ok(current))).toEqual({ kind: "unregister", token: current });
    expect(signOutPlan(undefined, ok(current))).toEqual({ kind: "unregister", token: current });
  });

  it.each(["not-allowed", "unavailable"] as const)("unregisters the kept token when the phone's is %s now", (failure) => {
    expect(signOutPlan(kept, err(failure))).toEqual({ kind: "unregister", token: kept });
  });

  it.each(["not-allowed", "unavailable"] as const)("signs out without asking Kin when no token is known and the phone's is %s", (failure) => {
    expect(signOutPlan(undefined, err(failure))).toEqual({ kind: "sign-out" });
  });
});
