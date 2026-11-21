import { describe, expect, it } from "vitest";
import { DeviceToken } from "./devices";

describe("DeviceToken", () => {
  it.each(["ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]", "ExpoPushToken[a1B2_c3-D4]"])(
    "accepts the push token Expo issues, %s",
    (token) => {
      expect(DeviceToken.safeParse(token).success).toBe(true);
    },
  );

  it.each([
    "",
    "ExponentPushToken[]",
    "ExponentPushToken[has space]",
    "ExponentPushToken[abc]; drop",
    "fcm-device-token",
    `ExponentPushToken[${"a".repeat(257)}]`,
  ])("refuses %s, which isn't an Expo push token", (token) => {
    expect(DeviceToken.safeParse(token).success).toBe(false);
  });
});
