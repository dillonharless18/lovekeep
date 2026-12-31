import { DeviceToken, err, HouseholdId, MeetingId, MemberId, ok, type HouseholdView } from "@lovekeep/shared";
import { registeringIsRetried, sessionToRegisterDeviceFor, signOutPlan, tapToFollow } from "./core";

const household: HouseholdView = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en", timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", loveLanguages: [], linked: true, you: true },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", loveLanguages: [], linked: false, you: false },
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

describe("registeringIsRetried", () => {
  it("retries one that failed, but never asks again for a permission refused", () => {
    expect([err("unreachable"), err("unavailable")].map(registeringIsRetried)).toEqual([true, true]);
    expect([err("not-allowed"), ok(undefined)].map(registeringIsRetried)).toEqual([false, false]);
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

  it.each(["not-allowed", "unavailable"] as const)("signs out without asking Lovekeep when no token is known and the phone's is %s", (failure) => {
    expect(signOutPlan(undefined, err(failure))).toEqual({ kind: "sign-out" });
  });
});

describe("tapToFollow", () => {
  const meetingId = MeetingId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f70");
  const summaryTap = { id: "push-1", data: { opens: { kind: "summary", meetingId } } };
  const whenReady = { ready: true, tap: summaryTap, lastFollowedId: undefined, outsideLinksFollowed: true };

  it("follows a summary-ready tap to the Summary it names", () => {
    expect(tapToFollow(whenReady)).toEqual({
      kind: "follow",
      tapId: "push-1",
      destination: { pathname: "/summary", params: { meeting: meetingId } },
    });
  });

  it("waits while the session isn't ready, with no tap, or once the tap is followed", () => {
    expect(tapToFollow({ ...whenReady, ready: false })).toEqual({ kind: "wait" });
    expect(tapToFollow({ ...whenReady, tap: undefined })).toEqual({ kind: "wait" });
    expect(tapToFollow({ ...whenReady, lastFollowedId: "push-1" })).toEqual({ kind: "wait" });
  });

  it("drops a tap while the recorder holds audio, so it's never replayed", () => {
    expect(tapToFollow({ ...whenReady, outsideLinksFollowed: false })).toEqual({ kind: "drop", tapId: "push-1" });
  });

  it.each([
    ["no data", undefined],
    ["data that opens nothing", {}],
    ["a place Lovekeep doesn't open", { opens: { kind: "settings" } }],
    ["a Meeting id that isn't one", { opens: { kind: "summary", meetingId: "../household" } }],
  ])("drops a tap with %s", (_, data) => {
    expect(tapToFollow({ ...whenReady, tap: { id: "push-1", data } })).toEqual({ kind: "drop", tapId: "push-1" });
  });
});
