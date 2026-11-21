import { DeviceToken, HouseholdId, MAX_DEVICE_TOKENS_PER_MEMBER, MemberId } from "@kin/shared";
import { describe, expect, it } from "vitest";
import { makeFakeClock } from "../clock/fake-clock";
import type { Household } from "../households/core";
import { makeFakeHouseholdsRepository } from "../households/fake-households-repository";
import { makeFakeDeviceTokensRepository } from "./fake-device-tokens-repository";
import { makeDevices } from "./shell";

const alex = { provider: "apple", subject: "apple-alex" } as const;
const sam = { provider: "apple", subject: "apple-sam" } as const;
const jordan = { provider: "apple", subject: "apple-jordan" } as const;
const stranger = { provider: "apple", subject: "apple-stranger" } as const;

const alexId = MemberId.parse("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d");
const samId = MemberId.parse("6b2e3d4c-5f6a-4b7c-9d8e-0f1a2b3c4d5e");
const jordanId = MemberId.parse("8d4a5f6e-7b8c-4d9e-8f0a-2b3c4d5e6f7a");

const alexAndSam: Household = {
  id: HouseholdId.parse("3b9e4f1a-2c7d-4e8b-9a6f-1d2c3b4a5e6f"),
  language: "en",
  members: [
    { id: alexId, name: "Alex", identity: alex },
    { id: samId, name: "Sam", identity: sam },
  ],
};

const jordanAndRiley: Household = {
  id: HouseholdId.parse("4d5e6f7a-8b9c-4d0e-8f1a-2b3c4d5e6f7a"),
  language: "en",
  members: [
    { id: jordanId, name: "Jordan", identity: jordan },
    { id: MemberId.parse("9e5b6a7f-8c9d-4e0f-9a1b-3c4d5e6f7a8b"), name: "Riley" },
  ],
};

const tokenFor = (device: string) => DeviceToken.parse(`ExponentPushToken[${device}]`);
const alexsPhone = tokenFor("alexs-phone");
const samsPhone = tokenFor("sams-phone");

const makeTestDevices = () => {
  const deviceTokensRepository = makeFakeDeviceTokensRepository();
  const clock = makeFakeClock(new Date("2026-11-21T12:00:00.000Z"));
  const devices = makeDevices({
    households: makeFakeHouseholdsRepository([alexAndSam, jordanAndRiley]),
    deviceTokensRepository,
    clock,
  });
  return { devices, deviceTokensRepository, clock };
};

describe("Devices", () => {
  it("registers a device for the signed-in Member, so reminders can reach them there", async () => {
    const { devices, deviceTokensRepository } = makeTestDevices();

    expect(await devices.registerDeviceFor(alex, alexsPhone)).toEqual({ ok: true, value: undefined });
    await devices.registerDeviceFor(sam, samsPhone);

    expect(await deviceTokensRepository.tokensOf(alexId)).toEqual([alexsPhone]);
    expect(await deviceTokensRepository.tokensOf(samId)).toEqual([samsPhone]);
  });

  it("registers the same device again without holding it twice", async () => {
    const { devices, deviceTokensRepository } = makeTestDevices();

    await devices.registerDeviceFor(alex, alexsPhone);
    await devices.registerDeviceFor(alex, alexsPhone);

    expect(await deviceTokensRepository.tokensOf(alexId)).toEqual([alexsPhone]);
  });

  it("moves a device to whoever signs in on it next, so the last owner's reminders stop reaching it", async () => {
    const { devices, deviceTokensRepository } = makeTestDevices();
    await devices.registerDeviceFor(alex, alexsPhone);

    await devices.registerDeviceFor(jordan, alexsPhone);

    expect(await deviceTokensRepository.tokensOf(alexId)).toEqual([]);
    expect(await deviceTokensRepository.tokensOf(jordanId)).toEqual([alexsPhone]);
  });

  it(`keeps only a Member's ${MAX_DEVICE_TOKENS_PER_MEMBER} newest devices`, async () => {
    const { devices, deviceTokensRepository, clock } = makeTestDevices();
    const tokens = Array.from({ length: MAX_DEVICE_TOKENS_PER_MEMBER + 1 }, (_, i) => tokenFor(`device-${i}`));
    for (const [minute, token] of tokens.entries()) {
      clock.set(new Date(Date.UTC(2026, 10, 21, 12, minute)));
      await devices.registerDeviceFor(alex, token);
    }

    const kept = await deviceTokensRepository.tokensOf(alexId);

    expect(kept).toHaveLength(MAX_DEVICE_TOKENS_PER_MEMBER);
    expect(kept).not.toContain(tokens[0]);
  });

  it("unregisters the signed-in Member's device, and leaves another Member's alone", async () => {
    const { devices, deviceTokensRepository } = makeTestDevices();
    await devices.registerDeviceFor(alex, alexsPhone);
    await devices.registerDeviceFor(sam, samsPhone);

    expect(await devices.unregisterDeviceFor(alex, alexsPhone)).toEqual({ ok: true, value: undefined });
    expect(await devices.unregisterDeviceFor(alex, samsPhone)).toEqual({ ok: true, value: undefined });

    expect(await deviceTokensRepository.tokensOf(alexId)).toEqual([]);
    expect(await deviceTokensRepository.tokensOf(samId)).toEqual([samsPhone]);
  });

  it("exports each Member only their own devices, and deletes them all with the Household", async () => {
    const { devices } = makeTestDevices();
    await devices.registerDeviceFor(alex, alexsPhone);
    await devices.registerDeviceFor(sam, samsPhone);

    expect(await devices.householdData.exportHouseholdData(alexAndSam, alex)).toEqual([
      { token: alexsPhone, registeredAt: "2026-11-21T12:00:00.000Z" },
    ]);
    expect(await devices.householdData.exportHouseholdData(alexAndSam, sam)).toEqual([
      { token: samsPhone, registeredAt: "2026-11-21T12:00:00.000Z" },
    ]);

    await devices.householdData.deleteHouseholdData(alexAndSam);

    expect(await devices.householdData.exportHouseholdData(alexAndSam, alex)).toEqual([]);
    expect(await devices.householdData.exportHouseholdData(alexAndSam, sam)).toEqual([]);
  });

  it("registers and unregisters nothing for someone without a Household", async () => {
    const { devices } = makeTestDevices();

    expect(await devices.registerDeviceFor(stranger, alexsPhone)).toEqual({ ok: false, error: "household-not-set-up" });
    expect(await devices.unregisterDeviceFor(stranger, alexsPhone)).toEqual({ ok: false, error: "household-not-set-up" });
  });

  it("registers nothing for a Household deleted while the device was registering", async () => {
    const { devices, deviceTokensRepository } = makeTestDevices();
    deviceTokensRepository.householdDeleted(alexAndSam.id);

    expect(await devices.registerDeviceFor(alex, alexsPhone)).toEqual({ ok: false, error: "household-not-set-up" });
    expect(await deviceTokensRepository.tokensOf(alexId)).toEqual([]);
  });
});
