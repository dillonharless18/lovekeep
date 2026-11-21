import { Platform } from "react-native";
import { expoPushRegistration } from "./expo-push-registration";
import type * as StandInNotifications from "./stand-in-notifications";

// A module mock: expo-notifications is native and can't run under Jest; the stand-in keeps state the tests assert on.
jest.mock("expo-notifications", () => jest.requireActual("./stand-in-notifications").notifications);

const { standIn } = jest.requireActual<typeof StandInNotifications>("./stand-in-notifications");

const originalOs = Platform.OS;

beforeEach(() => {
  standIn.reset();
});
afterEach(() => {
  Platform.OS = originalOs;
});

describe("expoPushRegistration", () => {
  it("asks for permission, then hands over the token Expo issues", async () => {
    expect(await expoPushRegistration.deviceToken("Reminders")).toEqual({
      ok: true,
      value: "ExponentPushToken[this-phone]",
    });
    expect(standIn.prompts()).toBe(1);
  });

  it("doesn't ask again once notifications are allowed", async () => {
    standIn.alreadyAnswered("granted");

    expect((await expoPushRegistration.deviceToken("Reminders")).ok).toBe(true);
    expect(standIn.prompts()).toBe(0);
  });

  it("hands over no token when the person says no", async () => {
    standIn.answersPromptWith("denied");

    expect(await expoPushRegistration.deviceToken("Reminders")).toEqual({ ok: false, error: "not-allowed" });
  });

  it("doesn't ask when the phone won't show the prompt again", async () => {
    standIn.alreadyAnswered("denied", { canAskAgain: false });

    expect(await expoPushRegistration.deviceToken("Reminders")).toEqual({ ok: false, error: "not-allowed" });
    expect(standIn.prompts()).toBe(0);
  });

  it.each([
    ["can't issue one", new Error("ERR_NOTIFICATIONS_NO_EXPERIENCE_ID")],
    ["issues something that isn't an Expo push token", "fcm-device-token"],
  ])("is unavailable when Expo %s", async (_, issued) => {
    standIn.issuesToken(issued);

    expect(await expoPushRegistration.deviceToken("Reminders")).toEqual({ ok: false, error: "unavailable" });
  });

  it.each([
    ["granted", { ok: true, value: "ExponentPushToken[this-phone]" }],
    ["undetermined", { ok: false, error: "not-allowed" }],
    ["denied", { ok: false, error: "not-allowed" }],
  ] as const)("hands over the token only if allowed, without asking, when permission is %s", async (answer, expected) => {
    standIn.alreadyAnswered(answer);

    expect(await expoPushRegistration.tokenWithoutAsking()).toEqual(expected);
    expect(standIn.prompts()).toBe(0);
  });

  it("is unavailable without asking when Expo can't issue one", async () => {
    standIn.alreadyAnswered("granted");
    standIn.issuesToken(new Error("offline"));

    expect(await expoPushRegistration.tokenWithoutAsking()).toEqual({ ok: false, error: "unavailable" });
  });

  it("sets up the reminders channel, under its translated name, before asking on Android", async () => {
    Platform.OS = "android";

    await expoPushRegistration.deviceToken("Reminders");

    expect(standIn.channels()).toEqual(new Map([["reminders", "Reminders"]]));
  });
});
