import { DeviceToken } from "@lovekeep/shared";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { systemClock } from "../clock/system-clock";
import { makeFakeDeviceTokensRepository } from "../devices/fake-device-tokens-repository";
import { tokensOf } from "../testing/device-tokens";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { alexAndSam, samId } from "../testing/households";
import { makeExpoPushNotifier } from "./expo-push-notifier";

const registeredDevice = process.env.LOVEKEEP_EXPO_TEST_DEVICE_TOKEN;
const accessToken = process.env.EXPO_ACCESS_TOKEN;

const fromLovekeepsTests = { title: "Lovekeep", body: "A test notification from Lovekeep's push notifier tests." };

const samHolds = async (token: DeviceToken, registeredAt = systemClock.now()) => {
  const deviceTokens = makeFakeDeviceTokensRepository({ householdsRepository: makeFakeHouseholdsRepository([alexAndSam]) });
  await deviceTokens.register(alexAndSam, { token, memberId: samId, registeredAt });
  const notifier = makeExpoPushNotifier({
    deviceTokens,
    clock: systemClock,
    ...(accessToken ? { accessToken } : {}),
  });
  return { deviceTokens, notifier };
};

describe("Expo push notifier against Expo's push service", () => {
  it.skipIf(!registeredDevice)("sends a notification to a registered device, and keeps it", async () => {
    const { deviceTokens, notifier } = await samHolds(DeviceToken.parse(registeredDevice));

    expect(await notifier.send(samId, fromLovekeepsTests)).toBe("sent");
    expect((await tokensOf(deviceTokens, samId)).length).toBe(1);
    expect((await deviceTokens.awaitingReceipts(new Date(Date.now() + 60_000), 10)).length).toBe(1);
  });

  it("forgets a token Expo never issued", async () => {
    const { deviceTokens, notifier } = await samHolds(DeviceToken.parse("ExponentPushToken[lovekeep-test-never-issued]"));

    expect(await notifier.send(samId, fromLovekeepsTests)).toBe("not-sent");
    expect((await tokensOf(deviceTokens, samId)).length).toBe(0);
  });

  it("asks Expo for a receipt it never issued, and keeps awaiting it", async () => {
    const neverIssued = DeviceToken.parse("ExponentPushToken[lovekeep-test-never-issued]");
    const sentAt = new Date(Date.now() - 16 * 60_000);
    const registeredAt = new Date(sentAt.getTime() - 60_000);
    const { deviceTokens, notifier } = await samHolds(neverIssued, registeredAt);
    await deviceTokens.awaitReceipts([{ receiptId: randomUUID(), token: neverIssued, memberId: samId, registeredAt, sentAt }]);
    // A spy: the log is the only place a failed receipt check shows.
    const errors = vi.spyOn(console, "error");

    await notifier.checkDeliveries();

    expect((await deviceTokens.awaitingReceipts(new Date(), 10)).length).toBe(1);
    expect(errors).not.toHaveBeenCalled();
  });
});
