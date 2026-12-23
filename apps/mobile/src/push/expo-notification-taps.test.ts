import { renderHook } from "@testing-library/react-native";
import { useExpoLastNotificationTap } from "./expo-notification-taps";
import type * as StandInNotifications from "./stand-in-notifications";

// A module mock: expo-notifications is native and can't run under Jest; the stand-in keeps state the tests assert on.
jest.mock("expo-notifications", () => jest.requireActual("./stand-in-notifications").notifications);

const { standIn, notifications } = jest.requireActual<typeof StandInNotifications>("./stand-in-notifications");

beforeEach(() => {
  standIn.reset();
});

describe("useExpoLastNotificationTap", () => {
  it("hands over the last notification tapped, with its data", async () => {
    standIn.respondedWith(notifications.DEFAULT_ACTION_IDENTIFIER, "push-1", { opens: { kind: "summary" } });

    const { result } = await renderHook(useExpoLastNotificationTap);

    expect(result.current).toEqual({ id: "push-1", data: { opens: { kind: "summary" } } });
  });

  it("has no tap before any notification is tapped, or for a notification's other actions", async () => {
    const before = await renderHook(useExpoLastNotificationTap);
    standIn.respondedWith("dismiss", "push-1", {});
    const otherAction = await renderHook(useExpoLastNotificationTap);

    expect(before.result.current).toBeUndefined();
    expect(otherAction.result.current).toBeUndefined();
  });
});
