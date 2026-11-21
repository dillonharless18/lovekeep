import { DeviceToken } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { systemClock } from "../clock/system-clock";
import { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import { alexAndSam, samId } from "../testing/households";
import { makeExpoPushNotifier } from "./expo-push-notifier";

const registeredDevice = process.env.KIN_EXPO_TEST_DEVICE_TOKEN;
const accessToken = process.env.EXPO_ACCESS_TOKEN;

const fromKinsTests = { title: "Kin", body: "A test notification from Kin's push notifier tests." };

const samHolds = async (token: DeviceToken) => {
  const deviceTokens = makeFakeDeviceTokensRepository();
  await deviceTokens.register(alexAndSam, { token, memberId: samId, registeredAt: systemClock.now() });
  const notifier = makeExpoPushNotifier({
    deviceTokens,
    clock: systemClock,
    ...(accessToken ? { accessToken } : {}),
  });
  return { deviceTokens, notifier };
};

describe.skipIf(!registeredDevice)("Expo push notifier against Expo's push service", () => {
  it("sends a notification to a registered device, and awaits its receipt", async () => {
    const { deviceTokens, notifier } = await samHolds(DeviceToken.parse(registeredDevice));

    expect(await notifier.send(samId, fromKinsTests)).toBe("sent");
    expect(await deviceTokens.awaitingReceipts(new Date(Date.now() + 60_000), 10)).toHaveLength(1);
  });

  it("forgets a token Expo never issued", async () => {
    const { deviceTokens, notifier } = await samHolds(DeviceToken.parse("ExponentPushToken[kin-test-never-issued]"));

    expect(await notifier.send(samId, fromKinsTests)).toBe("not-sent");
    expect(await deviceTokens.tokensOf(samId)).toEqual([]);
  });
});
