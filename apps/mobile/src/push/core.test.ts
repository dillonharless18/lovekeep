import { HouseholdId, MemberId, type HouseholdView } from "@kin/shared";
import { sessionToRegisterDeviceFor } from "./core";

const household: HouseholdView = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en", timeZone: "America/New_York",
  members: [
    { id: MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d"), name: "Alex", linked: true, you: true },
    { id: MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e"), name: "Sam", linked: false, you: false },
  ],
};

describe("sessionToRegisterDeviceFor", () => {
  it("registers the device once the Household is ready, for that session", () => {
    expect(sessionToRegisterDeviceFor({ status: "ready", sessionToken: "session-1", household }, undefined)).toBe(
      "session-1",
    );
  });

  it("doesn't ask again in the same session, whatever came of the first attempt", () => {
    expect(
      sessionToRegisterDeviceFor({ status: "ready", sessionToken: "session-1", household }, "session-1"),
    ).toBeUndefined();
  });

  it("registers again for a new session", () => {
    expect(sessionToRegisterDeviceFor({ status: "ready", sessionToken: "session-2", household }, "session-1")).toBe(
      "session-2",
    );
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
